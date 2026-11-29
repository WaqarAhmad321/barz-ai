import json
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import onnxruntime as ort
from pydantic import ValidationError

from app.core.schemas import StrictModel
from app.core.storage import sha256_file

MANIFEST_NAME = "manifest.json"


class ModelFile(StrictModel):
    path: str
    sha256: str


class ModelEntry(StrictModel):
    name: str
    source: str
    revision: str
    licence: str
    variant: str
    files: dict[str, ModelFile]


class ModelManifest(StrictModel):
    models: list[ModelEntry]


class ModelInfo(StrictModel):
    name: str
    source: str
    revision: str
    licence: str
    variant: str
    loaded: bool


class ModelIntegrityError(RuntimeError):
    pass


class ModelProvider(Protocol):
    @property
    def ready(self) -> bool: ...

    @property
    def problems(self) -> list[str]: ...

    def describe(self) -> list[ModelInfo]: ...


@dataclass(frozen=True)
class VerifiedModel:
    entry: ModelEntry
    paths: dict[str, Path]


def read_manifest(model_dir: Path) -> ModelManifest | None:
    path = model_dir / MANIFEST_NAME
    if not path.is_file():
        return None
    try:
        return ModelManifest.model_validate(json.loads(path.read_text()))
    except (ValidationError, json.JSONDecodeError) as exc:
        raise ModelIntegrityError(f"{path} is not a valid model manifest") from exc


def verify_model(model_dir: Path, entry: ModelEntry) -> VerifiedModel:
    """Checks every file of a manifest entry against its SHA-256; a mismatch stops startup."""
    root = model_dir.resolve()
    paths: dict[str, Path] = {}
    for role, file in entry.files.items():
        path = (root / file.path).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            raise ModelIntegrityError(f"model {entry.name}: file '{file.path}' is missing")
        if sha256_file(path) != file.sha256:
            raise ModelIntegrityError(f"model {entry.name}: '{file.path}' fails its SHA-256 check")
        paths[role] = path
    return VerifiedModel(entry=entry, paths=paths)


def onnx_session(path: Path, threads: int) -> ort.InferenceSession:
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def model_info(entry: ModelEntry, *, loaded: bool) -> ModelInfo:
    return ModelInfo(
        name=entry.name,
        source=entry.source,
        revision=entry.revision,
        licence=entry.licence,
        variant=entry.variant,
        loaded=loaded,
    )
