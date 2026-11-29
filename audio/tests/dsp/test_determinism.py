import json
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from app.dsp.chain import render_chain
from app.dsp.range import full_window
from app.dsp.resolve import resolve_track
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
