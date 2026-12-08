import hashlib
import json
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from app.dsp.chain import render_chain
from app.dsp.mix import MixInputs, render_mix
from app.dsp.models import DEFAULT_STAGE_ORDER
from app.dsp.range import full_window
from app.dsp.resolve import resolve_track, style_buses
from tests.dsp.mixing import beat_plan, mix_plan, track
from tests.dsp.signals import SR, synthetic_beat, synthetic_vocal
from tests.dsp.test_api import _chain_body, _master_body, _mix_body, _post, _store_flac, _store_mix
from tests.helpers import new_key


def _relabel(output: dict, label: str) -> dict:
    return {
        name: None
        if key is None
        else new_key(key.split("/")[0], key.rsplit(".", 1)[1], f"{label}-{name}")
        for name, key in output.items()
    }


def _hashes(result: dict) -> list[str]:
    return [item["sha256"] for item in result["outputs"]]


# sha256 of these renders' float32 samples, taken before the rider, the multiband compressor,
# stage_order, slapback and reverb ducking existed.
DEFAULT_STEM_SHA256 = "faf6a738b2142c15b5f0c1a74c3831e2b7fffea5744e6c746475b705e130f3f8"
DEFAULT_MIX_SHA256 = "b9d7b17fd0e6dd214c7136be854d01b7d1ea206a0437d6e2c9cb9851d4097b9e"


def _sha256(audio: np.ndarray) -> str:
    return hashlib.sha256(np.ascontiguousarray(audio, dtype=np.float32).tobytes()).hexdigest()


def test_default_plans_render_bit_identical_to_before_the_new_stages() -> None:
    take = synthetic_vocal(8.0, seed=5).audio * 0.5
    resolved = resolve_track("trap", "main")
    assert resolved.chain.stage_order == DEFAULT_STAGE_ORDER
    stem = render_chain(take, resolved.chain, full_window(take.size)).audio
    assert _sha256(stem) == DEFAULT_STEM_SHA256
    tracks = [track("main1", sends=resolved.sends, level_offset_lu=resolved.level_offset_lu)]
    plan = mix_plan(tracks, beat=beat_plan("presence"), buses=style_buses("trap", 92.0))
    assert plan.buses.reverb.duck_db == 0
    mixed = render_mix(plan, MixInputs({"main1": stem}, synthetic_beat(9.0, bpm=92.0))).audio
    assert _sha256(mixed) == DEFAULT_MIX_SHA256


def test_engine_render_is_bit_identical() -> None:
    take = synthetic_vocal(10.0, seed=14).audio
    plan = resolve_track("drill", "double").chain
    first = render_chain(take, plan, full_window(take.size)).audio
    second = render_chain(take, plan, full_window(take.size)).audio
    assert first.tobytes() == second.tobytes()


def test_every_format_renders_identically_twice(
    client: TestClient, headers: dict[str, str], storage_dir: Path
) -> None:
    take = _store_flac(storage_dir, synthetic_vocal(8.0, seed=2).audio * 0.5, "take", "det-take")
    beat = _store_flac(storage_dir, synthetic_beat(8.0) * 0.6, "beat", "det-beat", 44100)
    chain = _chain_body(take, "det-stem")
    chain_runs = [_post(client, "/v1/dsp/chain", chain, headers)]
    chain_runs.append(
        _post(
            client,
            "/v1/dsp/chain",
            chain | {"output": _relabel(chain["output"], "det-stem2")},
            headers,
        )
    )
    assert _hashes(chain_runs[0]) == _hashes(chain_runs[1])

    stem_key = chain["output"]["audio_key"]
    mix = _mix_body(stem_key, beat, "det-mix")
    mix_runs = [_post(client, "/v1/dsp/mix", mix, headers)]
    mix_runs.append(
        _post(client, "/v1/dsp/mix", mix | {"output": _relabel(mix["output"], "det-mix2")}, headers)
    )
    assert _hashes(mix_runs[0]) == _hashes(mix_runs[1])

    preview = _mix_body(stem_key, beat, "det-preview", (1000, 7000))
    preview_runs = [_post(client, "/v1/dsp/mix", preview, headers)]
    second = preview | {"output": _relabel(preview["output"], "det-preview2")}
    preview_runs.append(_post(client, "/v1/dsp/mix", second, headers))
    assert _hashes(preview_runs[0]) == _hashes(preview_runs[1])

    song = synthetic_beat(8.0) * 0.4
    mix_key = _store_mix(storage_dir, song, "det-master-mix")
    master = _master_body(mix_key, "det-master", mp3=True)
    master_runs = [_post(client, "/v1/dsp/master", master, headers)]
    master_runs.append(
        _post(
            client,
            "/v1/dsp/master",
            master | {"output": _relabel(master["output"], "det-master2")},
            headers,
        )
    )
    assert _hashes(master_runs[0]) == _hashes(master_runs[1])
    assert json.dumps(master_runs[0]["master_result"]) == json.dumps(
        master_runs[1]["master_result"]
    )
    assert np.isfinite(master_runs[0]["master_result"]["achieved_lufs"])
    assert SR == 48000
