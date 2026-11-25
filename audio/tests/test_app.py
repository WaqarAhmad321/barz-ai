from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.settings import Settings
from app.main import create_app


def test_health_is_public(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_v1_health_with_token(client: TestClient, token: str) -> None:
    response = client.get("/v1/health", headers={"X-Service-Token": token})
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "storage_writable": True}


def test_v1_health_reports_missing_storage(tmp_path: Path, token: str) -> None:
    missing = tmp_path / "nope"
    app = create_app(Settings(audio_service_token=token, storage_dir=missing))
    with TestClient(app) as test_client:
        response = test_client.get("/v1/health", headers={"X-Service-Token": token})
    assert response.json()["storage_writable"] is False


def test_missing_token_is_401_problem(client: TestClient) -> None:
    response = client.get("/v1/health")
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json() == {
        "type": "about:blank",
        "title": "Unauthorized",
        "status": 401,
        "detail": "Missing or invalid service token.",
    }


def test_wrong_token_is_401(client: TestClient) -> None:
    response = client.get("/v1/health", headers={"X-Service-Token": "x" * 40})
    assert response.status_code == 401
    assert response.json()["detail"] == "Missing or invalid service token."


def test_valid_request_id_is_echoed(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-Id": "abc.DEF_123-x"})
    assert response.headers["x-request-id"] == "abc.DEF_123-x"


@pytest.mark.parametrize("bad", ["has space", "a" * 129, "semi;colon"])
def test_invalid_request_id_is_replaced(client: TestClient, bad: str) -> None:
    response = client.get("/health", headers={"X-Request-Id": bad})
    generated = response.headers["x-request-id"]
    assert generated != bad
    assert len(generated) == 32


def test_unknown_path_is_404_problem(client: TestClient) -> None:
    response = client.get("/nope")
    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["title"] == "Not Found"


def test_short_token_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        Settings(audio_service_token="short", storage_dir=tmp_path)
