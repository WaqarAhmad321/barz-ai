"""Render-time targets from spec §9 on a 3-minute song; run with `uv run pytest -q -m perf`."""

import json
import time
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.dsp.audio_io import resample
from app.dsp.chain import render_chain
from app.dsp.hashing import settings_hash
from app.dsp.master import master
from app.dsp.mix import MixInputs, render_mix
from app.dsp.models import ChainPlan, MixPlan, MixStaging, RenderRange
from app.dsp.range import full_window, range_window
from app.dsp.resolve import master_plan, resolve_track
from app.dsp.timeline import ms_to_samples
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.dsp.perf.test_memory import probe, six_stem_plan
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal
from tests.helpers import new_key

pytestmark = pytest.mark.perf
SONG_S = 180.0
STEM_TARGET_S = 10.0
PREVIEW_TARGET_S = 2.0
CACHED_MIX_TARGET_S = 10.0
SCRATCH_MIX_TARGET_S = 45.0
MASTER_TARGET_S = 20.0
SILENCE_FACTOR = 1.5
STEMS = 6
PARALLEL_STEMS = 3


def _timed[T](work: Callable[[], T]) -> tuple[T, float]:
    started = time.perf_counter()
    result = work()
    return result, time.perf_counter() - started


@pytest.fixture(scope="module")
def take() -> np.ndarray:
    return synthetic_vocal(SONG_S, seed=40).audio * 0.5


@pytest.fixture(scope="module")
def plan() -> ChainPlan:
    return resolve_track("trap", "double").chain


@pytest.fixture(scope="module")
def stem_seconds(take: np.ndarray, plan: ChainPlan) -> float:
    _, elapsed = _timed(lambda: render_chain(take, plan, full_window(take.size)))
    print(f"3-minute stem: {elapsed:.2f} s")
    return elapsed


def test_three_minute_stem(stem_seconds: float) -> None:
    assert stem_seconds <= STEM_TARGET_S


def test_fifteen_second_preview(take: np.ndarray, plan: ChainPlan) -> None:
    start, end = ms_to_samples(60_000), ms_to_samples(75_000)
    window = range_window(start, end, take.size, 3.0)
    _, elapsed = _timed(lambda: render_chain(take, plan, window))
    print(f"15 s stem preview: {elapsed:.2f} s")
    assert elapsed <= PREVIEW_TARGET_S


def _render_stem(seed: int) -> np.ndarray:
    take = synthetic_vocal(SONG_S, seed=seed).audio * 0.5
    role = "main" if seed == 0 else ("double" if seed < 3 else "adlib")
    return render_chain(take, resolve_track("trap", role).chain, full_window(take.size)).audio


def _six_track_plan() -> list:
    roles = ["main", "double", "double", "adlib", "adlib", "adlib"]
    return [
        track(f"t{i}", role, sends=resolve_track("trap", role).sends, offset_ms=100.0 * i)  # type: ignore[arg-type]
        for i, role in enumerate(roles)
    ]


@pytest.fixture(scope="module")
def stems() -> dict[str, np.ndarray]:
    with ProcessPoolExecutor(PARALLEL_STEMS) as pool:
        rendered, elapsed = _timed(lambda: list(pool.map(_render_stem, range(STEMS))))
    print(f"6 stems, 3 at a time: {elapsed:.2f} s")
    pytest.stems_seconds = elapsed  # type: ignore[attr-defined]
    return {f"t{i}": stem for i, stem in enumerate(rendered)}


@pytest.fixture(scope="module")
def full_mix(stems: dict[str, np.ndarray]) -> tuple[np.ndarray, float]:
    beat = synthetic_beat(SONG_S + 2, bpm=140.0)
    plan = mix_plan(_six_track_plan(), beat=beat_plan("presence"))
    result, elapsed = _timed(lambda: render_mix(plan, MixInputs(stems, beat)))
    print(f"full mix with 6 cached stems: {elapsed:.2f} s")
    return result.audio, elapsed


def test_full_mix_with_cached_stems(full_mix: tuple[np.ndarray, float]) -> None:
    assert full_mix[1] <= CACHED_MIX_TARGET_S


def test_mix_from_scratch(full_mix: tuple[np.ndarray, float]) -> None:
    total = pytest.stems_seconds + full_mix[1]  # type: ignore[attr-defined]
    print(f"mix with 6 stems from scratch: {total:.2f} s")
    assert total <= SCRATCH_MIX_TARGET_S


def test_three_minute_master(full_mix: tuple[np.ndarray, float]) -> None:
    def work() -> object:
        return master(resample(full_mix[0], SR, 44100), master_plan("streaming"), 44100)

    _, elapsed = _timed(work)
    print(f"3-minute master: {elapsed:.2f} s")
    assert elapsed <= MASTER_TARGET_S


def test_silence_has_no_denormal_slowdown(stem_seconds: float, plan: ChainPlan) -> None:
    silence = np.zeros(round(SONG_S * SR))
    silence[SR : SR + 4800] = synthetic_vocal(1.0, seed=1).audio[:4800]
    _, elapsed = _timed(lambda: render_chain(silence, plan, full_window(silence.size)))
    print(f"3-minute near-silent stem: {elapsed:.2f} s (baseline {stem_seconds:.2f} s)")
    assert elapsed <= SILENCE_FACTOR * stem_seconds


PREVIEW_SONG_S = 210.0
PREVIEW_RANGE_MS = (60_000, 80_000)
PREVIEW_MEMORY_MIB = 768
PREVIEW_CALLS = 5


def test_mix_preview_with_stored_staging(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    """A 20 s preview of a 3.5-minute 6-track mix that reuses the full mix's staging, called
    several times in one fresh process: the median time and the memory peak over every call."""
    (storage_dir / "models").mkdir(exist_ok=True)
    tile = synthetic_vocal(30.0, seed=21, lead_silence_s=0.3).audio * 0.5
    plan = six_stem_plan(storage_dir, tile, PREVIEW_SONG_S, "preview")

    def body(mix: MixPlan, label: str, listen: bool) -> dict:
        data = json.loads(mix.model_dump_json())
        return {
            "plan": data,
            "plan_hash": settings_hash(data),
            "output": {
                "audio_key": new_key("render", "wav" if listen else "flac", f"{label}-audio"),
                "listen_key": new_key("render", "flac", f"{label}-listen") if listen else None,
                "peaks_key": new_key("render", "json", f"{label}-peaks"),
            },
        }

    response = client.post("/v1/dsp/mix", json=body(plan, "preview-full", True), headers=headers)
    assert response.status_code == 200, response.text
    staging = MixStaging.model_validate(response.json()["staging"])
    preview = plan.model_copy(
        update={
            "range": RenderRange(start_ms=PREVIEW_RANGE_MS[0], end_ms=PREVIEW_RANGE_MS[1]),
            "staging": staging,
        }
    )
    result = probe(
        storage_dir, "/v1/dsp/mix", body(preview, "preview", False), "20 s preview", PREVIEW_CALLS
    )
    assert result["seconds"] <= PREVIEW_TARGET_S
    assert result["peak_mib"] <= PREVIEW_MEMORY_MIB
