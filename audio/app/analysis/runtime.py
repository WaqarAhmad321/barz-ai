import logging
from dataclasses import dataclass, field

import numpy as np

from app.analysis.align.emissions import ALIGN_SAMPLE_RATE, EmissionModel, Wav2Vec2PhonemeModel
from app.analysis.align.vad import SileroVad
from app.core.logging import log_event
from app.core.models import (
    ModelEntry,
    ModelInfo,
    ModelIntegrityError,
    model_info,
    onnx_session,
    read_manifest,
    verify_model,
)
from app.core.settings import Settings

logger = logging.getLogger(__name__)

ALIGNER_NAME = "aligner"
VAD_NAME = "vad"
WARM_UP_SECONDS = 1.0


@dataclass
class AnalysisModels:
    aligner: EmissionModel | None = None
    vad: SileroVad | None = None
    entries: dict[str, ModelEntry] = field(default_factory=dict)
    load_problems: list[str] = field(default_factory=list)

    @property
    def ready(self) -> bool:
        return self.aligner is not None and self.vad is not None

    @property
    def problems(self) -> list[str]:
        return list(self.load_problems)

    def describe(self) -> list[ModelInfo]:
        loaded = {ALIGNER_NAME: self.aligner is not None, VAD_NAME: self.vad is not None}
        return [
            model_info(entry, loaded=loaded.get(name, False))
            for name, entry in sorted(self.entries.items())
            if name in loaded
        ]


def load_analysis_models(settings: Settings) -> AnalysisModels:
    """Loads the aligner and Silero VAD once per worker and runs one warm-up inference each.

    A missing manifest leaves the worker not ready; a file failing its SHA-256 stops startup.
    """
    manifest = read_manifest(settings.model_dir)
    if manifest is None:
        problem = f"no model manifest in {settings.model_dir}"
        log_event(logger, "models_missing", problem=problem)
        return AnalysisModels(load_problems=[problem])
    entries = {entry.name: entry for entry in manifest.models}
    missing = [name for name in (ALIGNER_NAME, VAD_NAME) if name not in entries]
    if missing:
        raise ModelIntegrityError(f"model manifest lacks {', '.join(missing)}")
    threads = settings.audio_threads_per_worker
    aligner_files = verify_model(settings.model_dir, entries[ALIGNER_NAME]).paths
    vad_files = verify_model(settings.model_dir, entries[VAD_NAME]).paths
    aligner = Wav2Vec2PhonemeModel.from_files(
        onnx_session(aligner_files["model"], threads), aligner_files["vocab"]
    )
    vad = SileroVad(onnx_session(vad_files["model"], 1))
    silence = np.zeros(int(WARM_UP_SECONDS * ALIGN_SAMPLE_RATE), dtype=np.float32)
    aligner.log_posteriors(silence)
    vad.probabilities(silence)
    log_event(
        logger,
        "models_loaded",
        aligner_variant=entries[ALIGNER_NAME].variant,
        aligner_revision=entries[ALIGNER_NAME].revision,
    )
    return AnalysisModels(aligner=aligner, vad=vad, entries=entries)
