from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.analysis.runtime import AnalysisModels
from app.core.settings import Settings
from app.main import create_app

TEST_TOKEN = "t" * 40
REQUEST_ID = "req-test-0001"


@pytest.fixture
def token() -> str:
    return TEST_TOKEN


@pytest.fixture
def headers() -> dict[str, str]:
    return {"X-Audio-Token": TEST_TOKEN, "X-Request-Id": REQUEST_ID}


@pytest.fixture
def storage_dir(tmp_path: Path) -> Path:
    root = tmp_path / "storage"
    root.mkdir()
    return root


@pytest.fixture
def settings(tmp_path: Path, storage_dir: Path) -> Settings:
    return Settings(
        audio_service_token=TEST_TOKEN,
        storage_dir=storage_dir,
        model_dir=tmp_path / "models",
        audio_threads_per_worker=2,
    )


@pytest.fixture
def models() -> AnalysisModels:
    return AnalysisModels()


@pytest.fixture
def app_factory(settings: Settings, models: AnalysisModels) -> Callable[[], FastAPI]:
    return lambda: create_app(settings, load_models=lambda _: models)


@pytest.fixture
def client(app_factory: Callable[[], FastAPI]) -> Iterator[TestClient]:
    with TestClient(app_factory()) as test_client:
        yield test_client
