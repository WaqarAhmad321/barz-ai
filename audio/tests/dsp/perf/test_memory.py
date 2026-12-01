"""Peak resident memory of 10-minute renders against the 1.5 GB per-call budget (spec §8).

Each render runs in a fresh process (`memory_probe`) on files written here, so the peak is the
call's own; run with `uv run pytest -q -m perf tests/dsp/perf/test_memory.py`.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

from app.core.audio_files import write_flac
from app.dsp.audio_io import resample, write_wav_float
from app.dsp.hashing import settings_hash
from app.dsp.models import DspModel, MixPlan
from app.dsp.resolve import master_plan, resolve_track, style_buses
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal
from tests.helpers import new_key

pytestmark = pytest.mark.perf
BUDGET_MIB = 1536
TAKE_S = 600.0
SONG_S = 594.0
TILE_S = 30.0
BEAT_RATE = 44100
AUDIO_DIR = Path(__file__).resolve().parents[3]
ROLES = ("main", "double", "double", "adlib", "adlib", "adlib")


def _tiled(audio: np.ndarray, seconds: float, rate: int = SR) -> np.ndarray:
    data = np.atleast_2d(audio)
    repeats = -(-round(seconds * rate) // data.shape[-1])
    return np.tile(data, repeats)[:, : round(seconds * rate)]


def _store_flac(root: Path, audio: np.ndarray, label: str, rate: int = SR) -> str:
    key = new_key("render", "flac", label)
    path = root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    write_flac(np.ascontiguousarray(np.atleast_2d(audio).T, dtype=np.float32), rate, path, 24)
    return key


def _store_wav(root: Path, audio: np.ndarray, label: str) -> str:
    key = new_key("render", "wav", label)
    path = root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    write_wav_float(path, audio, SR)
    return key


def _outputs(label: str, **extensions: str | None) -> dict[str, str | None]:
    return {
        name: None if ext is None else new_key("render", ext, f"{label}-{name}")
        for name, ext in extensions.items()
    }


def _plan_fields(plan: DspModel) -> dict:
    data = json.loads(plan.model_dump_json())
    return {"plan": data, "plan_hash": settings_hash(data)}


def probe(root: Path, path: str, body: dict, label: str, calls: int = 1) -> dict:
    body_path = root / f"{label}.json"
    body_path.write_text(json.dumps(body))
    module = "tests.dsp.perf.memory_probe"
    completed = subprocess.run(
        [sys.executable, "-m", module, path, str(root), str(body_path), str(calls)],
        cwd=AUDIO_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    result = json.loads(completed.stdout.strip().splitlines()[-1])
    print(
        f"{label}: peak {result['peak_mib']} MiB (baseline {result['baseline_mib']}), "
        f"{result['seconds']} s (calls {result['calls']})"
    )
    assert result["status"] == 200, result["detail"]
    return result


@pytest.fixture(scope="module")
def storage(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("memory")
    (root / "models").mkdir()
    return root


@pytest.fixture(scope="module")
def vocal_tile() -> np.ndarray:
    return synthetic_vocal(TILE_S, seed=21, lead_silence_s=0.3).audio * 0.5


def test_ten_minute_doubled_stem(storage: Path, vocal_tile: np.ndarray) -> None:
    take_key = _store_flac(storage, _tiled(vocal_tile, TAKE_S), "mem-take")
    body = {
        "take_key": take_key,
        "variant": "processed",
        "range": None,
        **_plan_fields(resolve_track("trap", "double").chain),
        "output": _outputs("mem-stem", audio_key="flac", peaks_key="json"),
    }
    assert probe(storage, "/v1/dsp/chain", body, "10-minute stem")["peak_mib"] <= BUDGET_MIB


def six_stem_plan(root: Path, vocal_tile: np.ndarray, seconds: float, label: str) -> MixPlan:
    """Six trap tracks (main, two stereo doubles, three ad-libs) over a 44.1 kHz beat."""
    tracks = []
    for index, role in enumerate(ROLES):
        stem = np.roll(_tiled(vocal_tile, seconds), index * SR // 3, axis=-1)
        if role == "double":
            stem = np.vstack([stem[0], np.roll(stem[0], 480)])
        key = _store_flac(root, stem, f"{label}-stem-{index}")
        resolved = resolve_track("trap", role)  # type: ignore[arg-type]
        tracks.append(
            track(
                f"t{index}",
                role,
                stem_key=key,
                sends=resolved.sends,
                level_offset_lu=resolved.level_offset_lu,
                offset_ms=100.0 * index,
            )
        )
    beat = resample(_tiled(synthetic_beat(TILE_S, bpm=140.0), seconds), SR, BEAT_RATE)
    beat_key = _store_flac(root, beat, f"{label}-beat", BEAT_RATE)
    return mix_plan(
        tracks, beat=beat_plan("presence", key=beat_key), buses=style_buses("trap", 140.0)
    )


def test_ten_minute_six_stem_mix(storage: Path, vocal_tile: np.ndarray) -> None:
    plan = six_stem_plan(storage, vocal_tile, SONG_S, "mem")
    body = {
        **_plan_fields(plan),
        "output": _outputs("mem-mix", audio_key="wav", listen_key="flac", peaks_key="json"),
    }
    assert probe(storage, "/v1/dsp/mix", body, "10-minute 6-stem mix")["peak_mib"] <= BUDGET_MIB


def test_ten_minute_master(storage: Path, vocal_tile: np.ndarray) -> None:
    beat = _tiled(synthetic_beat(TILE_S, bpm=90.0), TAKE_S)
    song = beat * 0.4 + np.vstack([_tiled(vocal_tile, TAKE_S)[0]] * 2) * 0.6
    body = {
        "mix_key": _store_wav(storage, song, "mem-master-mix"),
        **_plan_fields(master_plan("loud")),
        "tags": {"title": "Memory", "artist": None},
        "output": _outputs("mem-master", wav_key="wav", mp3_key="mp3", peaks_key="json"),
    }
    assert probe(storage, "/v1/dsp/master", body, "10-minute master")["peak_mib"] <= BUDGET_MIB
