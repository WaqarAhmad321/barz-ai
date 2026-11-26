import hashlib
import os
import re
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from app.core.errors import ErrorCode, ServiceError
from app.core.schemas import STORAGE_KEY_PATTERN

KEY_RE = re.compile(STORAGE_KEY_PATTERN)
HASH_CHUNK_BYTES = 1 << 20
TEMP_PREFIX = ".tmp-"
OUTPUT_FILE_MODE = 0o644


@dataclass(frozen=True)
class WrittenFile:
    key: str
    bytes: int
    sha256: str


def _invalid(key: str, reason: str) -> ServiceError:
    shown = key if len(key) <= 80 else key[:80] + "…"
    return ServiceError(ErrorCode.INVALID_STORAGE_KEY, f"Storage key '{shown}' {reason}.")


def validate_key(key: str) -> str:
    match = KEY_RE.fullmatch(key)
    if match is None:
        raise _invalid(key, "does not match <kind>/<h2>/<h32>.<ext>")
    _, prefix, name = key.split("/")
    if not name.startswith(prefix):
        raise _invalid(key, "has a folder that is not the first two characters of its name")
    return key


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(HASH_CHUNK_BYTES):
            digest.update(chunk)
    return digest.hexdigest()


class Storage:
    """Resolves server-provided keys inside STORAGE_DIR; never deletes stored files."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def _inside_root(self, path: Path, key: str) -> Path:
        root = self.root.resolve(strict=True)
        if not path.is_relative_to(root):
            raise _invalid(key, "resolves outside the storage root")
        return path

    def input_path(self, key: str) -> Path:
        validate_key(key)
        candidate = self.root / key
        try:
            resolved = candidate.resolve(strict=True)
        except (FileNotFoundError, NotADirectoryError):
            raise ServiceError(
                ErrorCode.INPUT_NOT_FOUND, f"No stored file at key '{key}'."
            ) from None
        self._inside_root(resolved, key)
        if not resolved.is_file():
            raise ServiceError(ErrorCode.INPUT_NOT_FOUND, f"No stored file at key '{key}'.")
        return resolved

    def output_path(self, key: str) -> Path:
        validate_key(key)
        target = self.root / key
        parent = target.parent
        for folder in (parent.parent, parent):
            if folder.is_symlink():
                self._inside_root(folder.resolve(), key)
        parent.mkdir(parents=True, exist_ok=True)
        resolved_parent = self._inside_root(parent.resolve(strict=True), key)
        final = resolved_parent / target.name
        if final.is_symlink() or (final.exists() and not final.is_file()):
            raise _invalid(key, "points at something that is not a regular file")
        return final

    @contextmanager
    def atomic_output(self, key: str) -> Iterator[Path]:
        """Yields a temp path in the key's folder; renames it onto the key when the block ends."""
        final = self.output_path(key)
        handle, temp_name = tempfile.mkstemp(prefix=TEMP_PREFIX, dir=final.parent)
        os.close(handle)
        temp = Path(temp_name)
        try:
            yield temp
            with temp.open("rb+") as written:
                os.fsync(written.fileno())
            temp.chmod(OUTPUT_FILE_MODE)
            temp.replace(final)
        finally:
            temp.unlink(missing_ok=True)

    def describe(self, key: str) -> WrittenFile:
        path = self.input_path(key)
        return WrittenFile(key=key, bytes=path.stat().st_size, sha256=sha256_file(path))

    def writable(self) -> bool:
        return self.root.is_dir() and os.access(self.root, os.W_OK | os.X_OK)


def require_distinct_keys(inputs: list[str], outputs: list[str]) -> None:
    if len(set(outputs)) != len(outputs) or set(inputs) & set(outputs):
        raise ServiceError(
            ErrorCode.INVALID_REQUEST,
            "Output keys must be distinct from each other and from every input key.",
        )
