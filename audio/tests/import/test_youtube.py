from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from yt_dlp.utils import DownloadError

from app.importer import youtube

URL = "https://www.youtube.com/watch?v=abcdefghijk"
KEY = "beat/ab/ab" + "c" * 30 + ".webm"
PAYLOAD = b"fake-audio-bytes"
ENDPOINT = "/v1/import/youtube"


class FakeDownloader:
    def __init__(self, options: dict[str, Any], info: dict[str, Any], calls: list[bool]) -> None:
        self.options = options
        self.info = info
        self.calls = calls

    def __enter__(self) -> "FakeDownloader":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def extract_info(self, url: str, download: bool) -> dict[str, Any]:
        self.calls.append(download)
        if isinstance(self.info.get("error"), Exception):
            raise self.info["error"]
        if download:
            folder = Path(self.options["outtmpl"]).parent
            (folder / "audio.webm").write_bytes(PAYLOAD)
        return self.info


@pytest.fixture
def fake_youtube(monkeypatch: pytest.MonkeyPatch) -> Callable[..., list[bool]]:
    def install(**info: Any) -> list[bool]:  # noqa: ANN401
        calls: list[bool] = []
        merged = {"duration": 180, "title": "Boom bap", "acodec": "opus", **info}
        monkeypatch.setattr(
            youtube, "make_downloader", lambda options: FakeDownloader(options, merged, calls)
        )
        return calls

    return install


def body(**changes: Any) -> dict[str, Any]:  # noqa: ANN401
    return {"url": URL, "output_key": KEY, "max_duration_s": 600, **changes}


def no_temp_left(storage_dir: Path) -> bool:
    temp_root = storage_dir / youtube.TEMP_FOLDER
    return not temp_root.exists() or not any(temp_root.iterdir())


def test_imports_audio_to_the_key(
    client: TestClient, headers: dict[str, str], storage_dir: Path, fake_youtube: Callable
) -> None:
    calls = fake_youtube()
    response = client.post(ENDPOINT, json=body(), headers=headers)
    assert response.status_code == 200
    assert response.json() == {"duration_s": 180.0, "title": "Boom bap"}
    assert (storage_dir / KEY).read_bytes() == PAYLOAD
    assert calls == [False, True]
    assert no_temp_left(storage_dir)


def test_short_links_are_accepted(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable
) -> None:
    fake_youtube(title=None)
    response = client.post(ENDPOINT, json=body(url="https://youtu.be/abcdefghijk"), headers=headers)
    assert response.status_code == 200
    assert response.json()["title"] is None


def test_too_long_is_refused_before_download(
    client: TestClient, headers: dict[str, str], storage_dir: Path, fake_youtube: Callable
) -> None:
    calls = fake_youtube(duration=601)
    response = client.post(ENDPOINT, json=body(), headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "too_long"
    assert calls == [False]
    assert not (storage_dir / KEY).exists()


def test_unknown_duration_is_too_long(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable
) -> None:
    fake_youtube(duration=None)
    response = client.post(ENDPOINT, json=body(), headers=headers)
    assert response.json()["code"] == "too_long"


def test_video_without_audio_is_refused(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable
) -> None:
    calls = fake_youtube(acodec="none")
    response = client.post(ENDPOINT, json=body(), headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "not_audio"
    assert calls == [False]


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/watch?v=abcdefghijk",
        "http://www.youtube.com/watch?v=abcdefghijk",
        "https://youtube.com.evil.test/watch?v=abcdefghijk",
        "https://evil.test/https://youtube.com/",
        "file:///etc/passwd",
    ],
)
def test_non_youtube_hosts_are_refused(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable, url: str
) -> None:
    calls = fake_youtube()
    response = client.post(ENDPOINT, json=body(url=url), headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"
    assert calls == []


@pytest.mark.parametrize(
    "key",
    [
        "../../etc/passwd",
        "beat/ab/not-hex.webm",
        "take/ab/" + "ab" + "c" * 30 + ".webm",
        "/abs/path.webm",
    ],
)
def test_bad_output_keys_are_refused(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable, key: str
) -> None:
    calls = fake_youtube()
    response = client.post(ENDPOINT, json=body(output_key=key), headers=headers)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_storage_key"
    assert calls == []


@pytest.mark.parametrize("failing_download", [False, True])
def test_yt_dlp_errors_become_youtube_unavailable(
    client: TestClient,
    headers: dict[str, str],
    storage_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
    failing_download: bool,
) -> None:
    class Failing(FakeDownloader):
        def extract_info(self, url: str, download: bool) -> dict[str, Any]:
            if download == failing_download:
                raise DownloadError("private video")
            return super().extract_info(url, download)

    info = {"duration": 60, "title": "x", "acodec": "opus"}
    monkeypatch.setattr(youtube, "make_downloader", lambda options: Failing(options, info, []))
    response = client.post(ENDPOINT, json=body(), headers=headers)
    assert response.status_code == 502
    assert response.json()["code"] == "youtube_unavailable"
    assert not (storage_dir / KEY).exists()
    assert no_temp_left(storage_dir)


def test_missing_token_is_401(client: TestClient, fake_youtube: Callable) -> None:
    fake_youtube()
    response = client.post(ENDPOINT, json=body())
    assert response.status_code == 401


def test_extra_fields_and_bad_limits_are_400(
    client: TestClient, headers: dict[str, str], fake_youtube: Callable
) -> None:
    fake_youtube()
    assert client.post(ENDPOINT, json=body(max_duration_s=601), headers=headers).status_code == 400
    assert client.post(ENDPOINT, json=body(extra=1), headers=headers).status_code == 400
