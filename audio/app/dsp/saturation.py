import numpy as np
from numpy.typing import NDArray

from app.dsp.filters import Audio, butter_sos, db_to_gain, oversampled_residual, sosfilt_in_place

DC_BLOCK_HZ = 10.0
DC_BLOCK_ORDER = 1


def shape(x: NDArray[np.floating], drive: float, bias: float) -> NDArray[np.floating]:
    """Asymmetric tanh with unity slope at zero, so quiet signals pass at their own level."""
    offset = np.tanh(bias)
    slope = drive * (1.0 - offset * offset)
    return (np.tanh(drive * x + bias) - offset) / slope


def saturate(x: Audio, rate_hz: int, drive_db: float, bias: float, mix: float) -> Audio:
    """x plus mix times what the 4x oversampled shaper adds, DC-blocked at 10 Hz.

    Only the added part goes through the oversampling filters and the DC block, so the dry
    signal keeps its top octave; mix 0 is the identity.
    """
    if mix <= 0:
        return x
    drive = db_to_gain(drive_db)
    added = oversampled_residual(x, lambda up: shape(up, drive, bias))
    added = sosfilt_in_place(butter_sos(DC_BLOCK_ORDER, DC_BLOCK_HZ, rate_hz, "highpass"), added)
    added *= mix
    added += x
    return added
