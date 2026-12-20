import shutil
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from yt_dlp import YoutubeDL
from yt_dlp.utils import YoutubeDLError, match_filter_func

from app.core.context import CallContext
from app.core.errors import ErrorCode, ServiceError
from app.core.storage import validate_key
from app.importer.models import YoutubeImportRequest, YoutubeImportResponse

ALLOWED_HOSTS = frozenset(
    {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
)
BEAT_KIND = "beat"
TEMP_FOLDER = "tmp"
TEMP_PREFIX = "yt-"
MAX_FILESIZE_BYTES = 120 * 1024 * 1024
SOCKET_TIMEOUT_SECONDS = 30
DOWNLOAD_RETRIES = 1
NO_AUDIO_CODEC = "none"


def make_downloader(options: dict[str, Any]) -> Any:  # noqa: ANN401
    """The one place yt-dlp is built; tests replace it so nothing touches the network."""
    return YoutubeDL(options)


def require_youtube_url(url: str) -> None:
    try:
        parts = urlsplit(url)
        allowed = parts.scheme == "https" and parts.hostname in ALLOWED_HOSTS
    except ValueError:
        allowed = False
    if not allowed:
        raise ServiceError(
            ErrorCode.INVALID_REQUEST,
            "The url must be an https link on youtube.com, music.youtube.com or youtu.be.",
        )


def require_beat_key(key: str) -> None:
    validate_key(key)
    if key.split("/", 1)[0] != BEAT_KIND:
        raise ServiceError(
            ErrorCode.INVALID_STORAGE_KEY,
            f"Output key '{key[:80]}' is not a {BEAT_KIND} key.",
        )


def _unavailable() -> ServiceError:
    return ServiceError(
        ErrorCode.YOUTUBE_UNAVAILABLE,
        "YouTube could not provide this video's audio. Check the link or try again later.",
    )


def _base_options() -> dict[str, Any]:
    return {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "format": "bestaudio",
        "socket_timeout": SOCKET_TIMEOUT_SECONDS,
        "retries": DOWNLOAD_RETRIES,
    }


def _inspect(url: str, max_duration_s: int) -> tuple[float, str | None]:
    try:
        with make_downloader(_base_options()) as downloader:
            info = downloader.extract_info(url, download=False)
    except YoutubeDLError:
        raise _unavailable() from None
    if not isinstance(info, dict):
        raise _unavailable()
    duration = info.get("duration")
    if not isinstance(duration, int | float) or duration <= 0 or duration > max_duration_s:
        raise ServiceError(
            ErrorCode.TOO_LONG,
            f"The video is longer than {max_duration_s} seconds or has no known length.",
        )
    if info.get("acodec") == NO_AUDIO_CODEC:
        raise ServiceError(ErrorCode.NOT_AUDIO, "The video has no audio track.")
    title = info.get("title")
    return float(duration), title if isinstance(title, str) else None


def _download(url: str, max_duration_s: int, folder: Path) -> Path:
    options = {
        **_base_options(),
        "outtmpl": str(folder / "audio.%(ext)s"),
        "max_filesize": MAX_FILESIZE_BYTES,
        "match_filter": match_filter_func(f"duration <= {max_duration_s}"),
        "overwrites": True,
    }
    try:
        with make_downloader(options) as downloader:
            downloader.extract_info(url, download=True)
    except YoutubeDLError:
        raise _unavailable() from None
    files = [path for path in folder.iterdir() if path.is_file() and path.suffix != ".part"]
    if len(files) != 1:
        raise _unavailable()
    return files[0]


def import_youtube(ctx: CallContext, body: YoutubeImportRequest) -> YoutubeImportResponse:
    require_youtube_url(body.url)
    require_beat_key(body.output_key)
    with ctx.heavy("analysis"):
        duration_s, title = _inspect(body.url, body.max_duration_s)
        temp_root = ctx.storage.root / TEMP_FOLDER
        temp_root.mkdir(parents=True, exist_ok=True)
        folder = Path(tempfile.mkdtemp(prefix=TEMP_PREFIX, dir=temp_root))
        try:
            downloaded = _download(body.url, body.max_duration_s, folder)
            with ctx.storage.atomic_output(body.output_key) as target:
                shutil.copyfile(downloaded, target)
        finally:
            shutil.rmtree(folder, ignore_errors=True)
    ctx.log(duration_s=duration_s, outcome="imported")
    return YoutubeImportResponse(duration_s=duration_s, title=title)
