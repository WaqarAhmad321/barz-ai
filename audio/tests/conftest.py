from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.settings import Settings
from app.main import create_app

TEST_TOKEN = "t" * 40


@pytest.fixture
def token() -> str:
    return TEST_TOKEN


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    settings = Settings(audio_service_token=TEST_TOKEN, storage_dir=tmp_path)
    with TestClient(create_app(settings)) as test_client:
        yield test_client
