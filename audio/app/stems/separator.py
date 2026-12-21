"""The one place Demucs is built. Torch loads only on the first split, so workers that never
split never pay its memory; tests replace `make_separator` with a stub."""

from functools import cache
from typing import Any, Protocol

import numpy as np

MODEL_NAME = "htdemucs"
MODEL_SAMPLE_RATE = 44_100
MODEL_CHANNELS = 2
SEGMENT_OVERLAP = 0.25
NORMALISE_EPSILON = 1e-8


class Separator(Protocol):
    sample_rate: int

    def separate(self, stereo: np.ndarray) -> dict[str, np.ndarray]:
        """Takes float32 (2, frames) at `sample_rate`; returns each stem the same shape."""
        ...


@cache
def _demucs_model() -> Any:  # noqa: ANN401
    from demucs.pretrained import get_model

    model = get_model(MODEL_NAME)
    model.eval()
    return model


class DemucsSeparator:
    sample_rate = MODEL_SAMPLE_RATE

    def separate(self, stereo: np.ndarray) -> dict[str, np.ndarray]:
        import torch
        from demucs.apply import apply_model

        model = _demucs_model()
        mix = torch.from_numpy(np.ascontiguousarray(stereo, dtype=np.float32))
        # The same per-track normalisation `demucs.separate` applies before the model.
        reference = mix.mean(0)
        mean, std = reference.mean(), reference.std()
        normalised = (mix - mean) / (std + NORMALISE_EPSILON)
        with torch.inference_mode():
            separated = apply_model(
                model,
                normalised[None],
                shifts=0,
                split=True,
                overlap=SEGMENT_OVERLAP,
                progress=False,
                num_workers=0,
            )[0]
        restored = separated * (std + NORMALISE_EPSILON) + mean
        return {
            str(name): restored[index].numpy().astype(np.float32, copy=False)
            for index, name in enumerate(model.sources)
        }


def make_separator(threads: int) -> Separator:
    import torch

    torch.set_num_threads(threads)
    return DemucsSeparator()
