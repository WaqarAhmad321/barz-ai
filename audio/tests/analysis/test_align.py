import time
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.analysis.align.emissions import Window, frame_count, plan_windows, stitch_windows
from app.analysis.runtime import EMISSIONS_LOCK, AnalysisModels, load_analysis_models
from app.core.deadline import Deadline
from app.core.exclusive import exclusive
from app.core.settings import Settings
from app.main import create_app
from tests.analysis.take_helpers import ANALYSIS_ID, store_audio
from tests.fakes.emissions import PlantedPhonemeModel, perform
from tests.fixtures import synth

ROUTE = "/v1/analyze/take/align"
MODEL_DIR = Path(__file__).parents[2] / "models"
LYRICS = [
    ("verse", [["M", "AE", "N"], ["T", "UU"], ["P", "AA", "R"]]),
    ("verse", [["D", "I", "L"], ["S", "E"], ["G", "AA"]]),
    ("hook", [["CH", "AA", "L"], ["B", "AA", "Z"]]),
    ("hook", [["JH", "AA", "N"], ["K", "AA", "M"]]),
]


def _bars(lyrics: list[tuple[str, list[list[str]]]] = LYRICS) -> list[dict]:
    return [
        {
            "ref": f"bar-{index}",
            "section_ref": section,
            "words": [{"pronunciations": [codes] if codes else []} for codes in words],
        }
        for index, (section, words) in enumerate(lyrics)
    ]


def _performance(
    order: list[int],
    start_s: float = 1.0,
    gap_s: float = 0.6,
    sung_words: dict[int, int] | None = None,
) -> tuple[list, dict]:
    """Timeline of the bars in `order`; `sung_words` keeps only a bar's first words."""
    timeline: list = []
    starts: dict[tuple[int, int], list[float]] = {}
    at = start_s
    for bar in order:
        words = LYRICS[bar][1][: (sung_words or {}).get(bar)]
        bar_timeline, word_starts = perform(words, at)
        timeline += bar_timeline
        for w, start in enumerate(word_starts):
            starts.setdefault((bar, w), []).append(start)
        at = bar_timeline[-1][0] + gap_s
    return timeline, starts


def _client(settings: Settings, models: AnalysisModels) -> TestClient:
    return TestClient(create_app(settings, load_models=lambda _: models))


def _align(
    settings: Settings,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    timeline: list,
    bars: list[dict],
    seconds: float = 12.0,
) -> dict:
    models = AnalysisModels(aligner=PlantedPhonemeModel(timeline))
    with _client(settings, models) as client:
        key = store_audio(storage_dir, tmp_path, synth.silence(seconds), "take", "align")
        body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": bars}
        response = client.post(ROUTE, json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_matching_lyrics_align_each_word_where_it_was_said(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline, starts = _performance([0, 1, 2, 3])
    result = _align(settings, headers, storage_dir, tmp_path, timeline, _bars())
    assert result["method"] == "ctc"
    assert result["failure_reason"] is None
    assert result["coverage"] == 1.0
    assert [b["bar_ref"] for b in result["performed_bars"]] == ["bar-0", "bar-1", "bar-2", "bar-3"]
    for b, bar in enumerate(result["performed_bars"]):
        for word in bar["words"]:
            assert abs(word["start_ms"] / 1000 - starts[(b, word["index"])][0]) <= 0.02
            assert word["status"] == "aligned"
            assert all(p["confidence"] > 0.8 for p in word["phones"])
    assert result["skipped_bar_refs"] == []


def test_repeated_hook_and_dropped_bar(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline, _ = _performance([0, 2, 3, 2, 3])
    result = _align(settings, headers, storage_dir, tmp_path, timeline, _bars())
    assert result["method"] == "ctc"
    refs = [(b["bar_ref"], b["occurrence"]) for b in result["performed_bars"]]
    assert refs == [("bar-0", 1), ("bar-2", 1), ("bar-3", 1), ("bar-2", 2), ("bar-3", 2)]
    assert result["skipped_bar_refs"] == ["bar-1"]
    assert {r["bar_ref"]: r["occurrences"] for r in result["repeated"]} == {"bar-2": 2, "bar-3": 2}
    assert {(u["bar_ref"], u["index"]) for u in result["unplaced"]} == {
        ("bar-1", 0),
        ("bar-1", 1),
        ("bar-1", 2),
    }


def test_take_that_stops_mid_bar_keeps_its_alignment(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline, starts = _performance([0, 1, 2, 3], sung_words={3: 1})
    result = _align(settings, headers, storage_dir, tmp_path, timeline, _bars())
    assert (result["method"], result["failure_reason"]) == ("ctc", None)
    assert result["margin_per_frame"] is not None
    assert result["margin_per_frame"] > 0.25
    last = result["performed_bars"][-1]
    assert last["bar_ref"] == "bar-3"
    assert [w["status"] for w in last["words"]] == ["aligned", "unplaced"]
    assert abs(last["words"][0]["start_ms"] / 1000 - starts[(3, 0)][0]) <= 0.02
    assert [(u["bar_ref"], u["index"]) for u in result["unplaced"]] == [("bar-3", 1)]


def test_bar_that_drops_its_last_two_words_stays_performed(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline, _ = _performance([0, 1, 2, 3], sung_words={1: 1})
    result = _align(settings, headers, storage_dir, tmp_path, timeline, _bars())
    assert result["method"] == "ctc"
    assert [b["bar_ref"] for b in result["performed_bars"]] == ["bar-0", "bar-1", "bar-2", "bar-3"]
    assert result["skipped_bar_refs"] == []
    bar_1 = result["performed_bars"][1]["words"]
    assert [w["status"] for w in bar_1] == ["aligned", "unplaced", "unplaced"]
    assert {(u["bar_ref"], u["index"]) for u in result["unplaced"]} == {("bar-1", 1), ("bar-1", 2)}


def test_lyrics_that_do_not_match_fall_back(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    other = [("verse", [["S", "S", "S"], ["Z", "Z"]])] * 4
    timeline, _ = _performance([0, 1, 2, 3])
    result = _align(settings, headers, storage_dir, tmp_path, timeline, _bars(other))
    assert result["method"] == "onset_fallback"
    assert result["failure_reason"] == "low_coverage"


def test_no_lyrics_falls_back_without_running_the_model(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    empty = [("verse", [[], []])]
    result = _align(settings, headers, storage_dir, tmp_path, [], _bars(empty))
    assert (result["method"], result["failure_reason"]) == ("onset_fallback", "no_lyrics")


def test_unknown_phones_become_wildcards(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    lyrics = [("verse", [["M", "AE", "N"], ["QQ"], ["P", "AA", "R"]])]
    timeline, _ = perform([["M", "AE", "N"]], 1.0)
    later, _ = perform([["P", "AA", "R"]], 2.0)
    result = _align(settings, headers, storage_dir, tmp_path, timeline + later, _bars(lyrics))
    statuses = [w["status"] for w in result["performed_bars"][0]["words"]]
    assert statuses == ["aligned", "wildcard", "aligned"]


def test_second_pronunciation_is_aligned_with_its_own_phones(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    bars = _bars([("verse", [["M", "AE", "N"], ["T", "UU"]])])
    bars[0]["words"][1]["pronunciations"] = [["T", "UU"], ["D", "O"]]
    timeline, _ = perform([["M", "AE", "N"], ["D", "O"]], 1.0)
    result = _align(settings, headers, storage_dir, tmp_path, timeline, bars)
    second = result["performed_bars"][0]["words"][1]
    assert second["status"] == "aligned"
    assert [p["code"] for p in second["phones"]] == ["D", "O"]
    assert all(p["confidence"] > 0.8 for p in second["phones"])


def test_nasal_vowel_heard_as_its_nasal_token_is_expected(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline = [(1.0, "m"), (1.06, "ɑ̃"), (1.12, "n")]
    bars = _bars([("verse", [["M", "AA~", "N"]])])
    result = _align(settings, headers, storage_dir, tmp_path, timeline, bars)
    vowel = result["performed_bars"][0]["words"][0]["phones"][1]
    assert vowel["heard_ipa"] == "ɑ̃"
    assert "ɑ̃" in vowel["expected_ipa"]


def test_aligner_not_loaded_falls_back_in_band_with_model_error(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    with _client(settings, AnalysisModels()) as client:
        key = store_audio(storage_dir, tmp_path, synth.silence(4.0), "take", "nomodel")
        body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": _bars()}
        response = client.post(ROUTE, json=body, headers=headers)
    assert response.status_code == 200
    result = response.json()
    assert (result["method"], result["failure_reason"]) == ("onset_fallback", "model_error")
    assert result["performed_bars"] == []


class _SlowWindowsModel(PlantedPhonemeModel):
    """Runs the real window planner, spending a fixed time on each window it is allowed."""

    def __init__(self, seconds_per_window: float) -> None:
        super().__init__([])
        self.seconds_per_window = seconds_per_window
        self.windows_run = 0

    def log_posteriors(
        self, audio_16k: np.ndarray, include: Callable[[Window], bool] | None = None
    ) -> np.ndarray:
        def run_window(chunk: np.ndarray) -> np.ndarray:
            time.sleep(self.seconds_per_window)
            self.windows_run += 1
            frames = frame_count(chunk.size)
            return np.full((frames, len(self.vocabulary)), -1.0, dtype=np.float32)

        return stitch_windows(
            audio_16k, len(self.vocabulary), run_window, 0, include or (lambda _: True)
        )


def _deadline_in(seconds: float) -> str:
    return str(round((time.time() + seconds) * 1000))


def test_deadline_is_checked_between_emission_windows(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    model = _SlowWindowsModel(seconds_per_window=0.6)
    take = synth.white_noise(100.0, 0.05)
    with _client(settings, AnalysisModels(aligner=model)) as client:
        key = store_audio(storage_dir, tmp_path, take, "take", "slow")
        body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": _bars()}
        response = client.post(
            ROUTE, json=body, headers={**headers, "X-Deadline-Ms": _deadline_in(1.5)}
        )
    assert response.status_code == 504
    assert response.json()["code"] == "deadline_exceeded"
    assert 1 <= model.windows_run < len(plan_windows(100 * 16_000))


def test_emissions_wait_for_another_worker_within_the_deadline(
    settings: Settings, headers: dict[str, str], storage_dir: Path, tmp_path: Path
) -> None:
    timeline, _ = _performance([0, 1, 2, 3])
    with _client(settings, AnalysisModels(aligner=PlantedPhonemeModel(timeline))) as client:
        key = store_audio(storage_dir, tmp_path, synth.silence(12.0), "take", "locked")
        body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": _bars()}
        with exclusive(EMISSIONS_LOCK, Deadline(None), "test"):
            waited = client.post(
                ROUTE, json=body, headers={**headers, "X-Deadline-Ms": _deadline_in(1.0)}
            )
        released = client.post(ROUTE, json=body, headers=headers)
    assert (waited.status_code, waited.json()["code"]) == (504, "deadline_exceeded")
    assert released.status_code == 200
    assert released.json()["method"] == "ctc"


@pytest.fixture
def real_models(settings: Settings) -> AnalysisModels:
    return load_analysis_models(settings.model_copy(update={"model_dir": MODEL_DIR}))


@pytest.mark.models
def test_real_model_rejects_lyrics_the_take_does_not_contain(
    settings: Settings,
    headers: dict[str, str],
    storage_dir: Path,
    tmp_path: Path,
    real_models: AnalysisModels,
) -> None:
    assert real_models.ready
    take = synth.synthetic_take([1.0 + 0.3 * i for i in range(20)], seconds=9.0)
    with _client(settings, real_models) as client:
        key = store_audio(storage_dir, tmp_path, np.asarray(take), "take", "real")
        body = {"analysis_id": ANALYSIS_ID, "input_key": key, "bars": _bars()}
        response = client.post(ROUTE, json=body, headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["failure_reason"] == "low_coverage"


class _DeafVad:
    def regions(self, audio: np.ndarray) -> list:
        return []


def test_windows_with_energy_run_even_when_the_vad_hears_nothing() -> None:
    from app.analysis.align.pipeline import _speech_windows

    audio = np.zeros(16_000 * 45, dtype=np.float32)
    audio[16_000 * 25 : 16_000 * 30] = 0.1 * np.sin(np.arange(16_000 * 5) / 5)
    include = _speech_windows(AnalysisModels(vad=_DeafVad()), audio)  # type: ignore[arg-type]
    assert [include(w) for w in plan_windows(audio.size)] == [False, True, False]
