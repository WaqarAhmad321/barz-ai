"""Builds the /v1/dsp response goldens; tests compare against them and never write them.

They pin the version, chain, mix and master responses for the requests tests/dsp/test_api.py
sends. After an intended change, regenerate and review the diff:

    uv run python -m tests.dsp.golden_responses
"""

import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.analysis.runtime import AnalysisModels
from app.core.settings import Settings
from app.main import create_app
from tests.dsp.test_api import (
    _chain_body,
    _master_body,
    _mix_body,
    _post,
    _render_stem,
    _store_flac,
    _store_mix,
    beat_audio,
    master_song,
    take_audio,
)
from tests.helpers import write_golden

TOKEN = "g" * 40
HEADERS = {"X-Audio-Token": TOKEN, "X-Request-Id": "golden-responses"}
BEAT_RATE_HZ = 44100


def responses(client: TestClient, storage_dir: Path) -> dict[str, object]:
    take_key = _store_flac(storage_dir, take_audio(), "take", "dsp-take")
    beat_key = _store_flac(storage_dir, beat_audio(), "beat", "dsp-beat", BEAT_RATE_HZ)
    version = client.get("/v1/dsp/version", headers=HEADERS)
    assert version.status_code == 200, version.text
    stem_key = _render_stem(client, HEADERS, take_key, "dsp-mix-stem")
    mix_key = _store_mix(storage_dir, master_song(), "dsp-master-mix")
    return {
        "dsp_version": version.json(),
        "dsp_chain": _post(client, "/v1/dsp/chain", _chain_body(take_key), HEADERS),
        "dsp_mix": _post(client, "/v1/dsp/mix", _mix_body(stem_key, beat_key, "dsp-mix"), HEADERS),
        "dsp_master": _post(
            client, "/v1/dsp/master", _master_body(mix_key, "dsp-master", mp3=True), HEADERS
        ),
    }


def main() -> None:
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        storage_dir = root / "storage"
        storage_dir.mkdir()
        settings = Settings(
            audio_service_token=TOKEN,
            storage_dir=storage_dir,
            model_dir=root / "models",
            audio_threads_per_worker=2,
        )
        app = create_app(settings, load_models=lambda _: AnalysisModels())
        with TestClient(app) as client:
            for name, body in responses(client, storage_dir).items():
                write_golden(name, body)


if __name__ == "__main__":
    main()
