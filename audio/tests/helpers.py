import hashlib
import json
import secrets
import shutil
from pathlib import Path

from fastapi.testclient import TestClient

GOLDEN_DIR = Path(__file__).parent / "golden"


def new_key(kind: str, ext: str, label: str | None = None) -> str:
    """A storage key; a label makes it deterministic (golden files stay stable)."""
    h32 = hashlib.sha256(label.encode()).hexdigest()[:32] if label else secrets.token_hex(16)
    return f"{kind}/{h32[:2]}/{h32}.{ext}"


def store(
    storage_dir: Path,
    source: Path,
    kind: str = "take",
    ext: str | None = None,
    label: str | None = None,
) -> str:
    key = new_key(kind, ext or source.suffix.lstrip("."), label)
    target = storage_dir / key
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    return key


def ingest_outputs(kind: str, label: str | None = None) -> dict[str, str]:
    return {
        role: new_key(kind, ext, f"{label}-{role}" if label else None)
        for role, ext in (
            ("processing", "flac"),
            ("sync", "flac"),
            ("stream", "m4a"),
            ("peaks", "json"),
        )
    }


def post(client: TestClient, path: str, body: object, headers: dict[str, str]) -> dict:
    response = client.post(path, json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def write_golden(name: str, body: object) -> None:
    GOLDEN_DIR.mkdir(exist_ok=True)
    (GOLDEN_DIR / f"{name}.json").write_text(json.dumps(body, indent=2, sort_keys=True) + "\n")
