import numpy as np
from numpy.typing import NDArray

from app.dsp.filters import Audio, butter_sos, db_to_gain, downsample, sosfilt_flushed, upsample

DC_BLOCK_HZ = 10.0
DC_BLOCK_ORDER = 1


def shape(x: NDArray[np.floating], drive: float, bias: float) -> NDArray[np.floating]:
    """Asymmetric tanh with unity slope at zero, so quiet signals pass at their own level."""
    offset = np.tanh(bias)
    slope = drive * (1.0 - offset * offset)
    return (np.tanh(drive * x + bias) - offset) / slope


def saturate(x: Audio, rate_hz: int, drive_db: float, bias: float, mix: float) -> Audio:
    """Oversampled 4x, blended wet/dry, then DC-blocked at 10 Hz; mix 0 is the identity."""
    if mix <= 0:
        return x
    wet = downsample(shape(upsample(x), db_to_gain(drive_db), bias))[..., : x.shape[-1]]
    blended = (1.0 - mix) * x + mix * wet
    return sosfilt_flushed(butter_sos(DC_BLOCK_ORDER, DC_BLOCK_HZ, rate_hz, "highpass"), blended)
