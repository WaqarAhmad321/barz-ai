import json
from contextlib import ExitStack
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.dsp.hashing import canonical, round_half_up, settings_hash
from app.dsp.models import DEFAULT_STAGE_ORDER
from app.dsp.plan import TrackPlanRequest, preset_catalogue
from app.dsp.presets import MACRO_IDS, PRESETS
from tests.dsp.golden_plans import (
    HASH_GOLDEN,
    PLANS_GOLDEN,
    as_json,
    plans_golden,
    settings_hash_golden,
)
from tests.dsp.signals import synthetic_beat
from tests.dsp.test_api import (
    _chain_body,
    _master_body,
    _mix_body,
    _render_stem,
    _store_mix,
)
from tests.helpers import GOLDEN_DIR


def _golden(name: str) -> object:
    return json.loads((GOLDEN_DIR / f"{name}.json").read_text())


def test_plan_golden_is_what_resolution_returns() -> None:
    assert _golden(PLANS_GOLDEN) == as_json(plans_golden())


def test_settings_hash_golden_is_what_hashing_returns() -> None:
    golden = _golden(HASH_GOLDEN)
    assert golden == as_json(settings_hash_golden())
    assert settings_hash(golden["plan"]) == golden["hash"]


@pytest.mark.parametrize(
    ("value", "decimals", "expected"),
    [(0.125, 2, 0.13), (-0.125, 2, -0.13), (2.675, 2, 2.68), (1.25, 1, 1.3), (-0.004, 2, 0)],
)
def test_rounding_is_half_up_on_the_decimal_form(
    value: float, decimals: int, expected: float
) -> None:
    assert round_half_up(value, decimals) == expected
    assert type(round_half_up(value, decimals)) is type(expected)


def test_float_noise_and_key_order_keep_the_hash() -> None:
    plan = _golden(HASH_GOLDEN)["plan"]
    noisy = json.loads(json.dumps(plan, sort_keys=True))
    noisy["compressor"]["makeup_db"] += 1e-9
    assert settings_hash(noisy) == settings_hash(plan)
    changed = json.loads(json.dumps(plan))
    changed["de_ess"]["depth_db"] += 0.5
    assert settings_hash(changed) != settings_hash(plan)
    assert canonical(0.125, "gain_db") == 0.13


def test_every_macro_step_moves_the_golden_plan() -> None:
    walk = _golden(PLANS_GOLDEN)["macros"]
    assert {next(iter(entry["request"]["macros"])) for entry in walk} == set(MACRO_IDS)
    for macro in MACRO_IDS:
        resolved = [
            (entry["response"]["plan_hash"], json.dumps(entry["response"]["sends"]))
            for entry in walk
            if macro in entry["request"]["macros"]
        ]
        assert len(set(resolved)) == len(resolved), macro


def _post_plan(client: TestClient, headers: dict[str, str], body: object) -> dict:
    response = client.post("/v1/dsp/plan", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("group", ["tracks", "auto", "macros", "master", "mix"])
def test_plan_endpoint_answers_the_golden_requests(
    client: TestClient, headers: dict[str, str], group: str
) -> None:
    for entry in _golden(PLANS_GOLDEN)[group]:
        answer = _post_plan(client, headers, entry["request"])
        assert answer.pop("dsp_version")
        assert answer == entry["response"]


def _track_body(**changes: object) -> dict:
    body = json.loads(
        TrackPlanRequest(
            kind="track",
            style="trap",
            role="main",
            preset=None,
            macros={},
            overrides={},
            bypass={},
            analysis=None,
            slot={"index": 0, "count": 1},
        ).model_dump_json()
    )
    return body | changes


@pytest.mark.parametrize(
    "changes",
    [
        {"overrides": {"nope": {"x": 1}}},
        {"overrides": {"de_ess": {"depth_db": 40}}},
        {"overrides": {"de_ess": {"wobble": 1}}},
        {"bypass": {"output": True}},
        {"macros": {"air": 101}},
        {"macros": {"sparkle": 50}},
        {"slot": {"index": 2, "count": 2}},
        {"style": "polka"},
        {"overrides": {"multiband": {"low_hz": 40}}},
        {"overrides": {"rider": {"range_db": 13}}},
        {"stage_order": ["compressor", "eq_corrective"]},
        {"stage_order": ["compressor"] * 8},
        {"stage_order": ["gate", *DEFAULT_STAGE_ORDER[1:]]},
    ],
)
def test_bad_track_plans_are_400(
    client: TestClient, headers: dict[str, str], changes: dict
) -> None:
    response = client.post("/v1/dsp/plan", json=_track_body(**changes), headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"


def test_custom_master_needs_its_levels(client: TestClient, headers: dict[str, str]) -> None:
    entry = _golden(PLANS_GOLDEN)["master"][-1]["request"]
    entry["settings"]["target_lufs"] = None
    response = client.post("/v1/dsp/plan", json=entry, headers=headers)
    assert response.status_code == 400


def test_presets_catalogue(client: TestClient, headers: dict[str, str]) -> None:
    response = client.get("/v1/dsp/presets", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert {entry["id"] for entry in body["presets"]} == set(PRESETS)
    assert body["default_presets"]["trap"]["adlib"] == "adlib_hype"
    assert body["macros"] == list(MACRO_IDS)
    assert body["style_buses"]["lofi"]["reverb"]["type"] == "hall"
    assert body["master"]["target"] == "streaming"
    assert preset_catalogue().model_dump(mode="json")["styles"] == body["styles"]
    assert client.get("/v1/dsp/presets").status_code == 401


def test_renders_refuse_a_plan_that_does_not_match_its_hash_even_when_busy(
    client: TestClient, headers: dict[str, str], take_key: str, storage_dir: Path
) -> None:
    chain = _chain_body(take_key, "dsp-hash-chain")
    chain["plan"]["de_ess"]["depth_db"] = 3.0
    stem_key = _render_stem(client, headers, take_key, "dsp-hash-stem")
    beat = _store_mix(storage_dir, synthetic_beat(6.0) * 0.5, "dsp-hash-beat")
    mix = _mix_body(stem_key, beat, "dsp-hash-mix")
    mix["plan"]["tracks"][0]["gain_trim_db"] = 3.0
    master = _master_body(_store_mix(storage_dir, np.zeros((2, 4800)), "dsp-hash-m"), "h", False)
    master["plan"]["air_db"] = 1.0
    limiter = client.app.state.limiter  # type: ignore[attr-defined]
    with ExitStack() as busy:
        for _ in range(limiter.capacity["render"]):
            busy.enter_context(limiter.slot("render"))
        for path, body in (
            ("/v1/dsp/chain", chain),
            ("/v1/dsp/mix", mix),
            ("/v1/dsp/master", master),
        ):
            response = client.post(path, json=body, headers=headers)
            assert response.status_code == 422, path
            assert response.json()["code"] == "plan_hash_mismatch"
            for key in body["output"].values():
                assert key is None or not (storage_dir / key).exists()
