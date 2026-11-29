"""librosa's STFT-based features, a block of frames at a time: the whole-signal calls hold
several full spectrograms of a 10-minute beat at once, these hold one block and its overlap.
Each frame is the same FFT of the same samples, so the STFT and the HPSS harmonic signal are
bit-identical to librosa's; the mel matrix product can differ in the last float32 bit, as it
already does between BLAS thread counts."""

import librosa
import numpy as np
import scipy.ndimage
from scipy.signal import ShortTimeFFT, get_window

BLOCK_FRAMES = 2048
WELCH_BLOCK_SEGMENTS = 512
HPSS_KERNEL = 31
HPSS_N_FFT = 2048
HPSS_HOP = HPSS_N_FFT // 4
ONSET_N_FFT = 2048


def frame_count(samples: int, hop: int) -> int:
    """Frames in a centred STFT, as librosa counts them."""
    return 1 + samples // hop


def centred_segment(
    y: np.ndarray, frame_length: int, hop: int, first: int, last: int
) -> np.ndarray:
    """The samples frames [first, last) of a centred, zero-padded framing of `y` cover, so an
    uncentred call on the segment yields exactly those frames."""
    start = first * hop - frame_length // 2
    stop = (last - 1) * hop - frame_length // 2 + frame_length
    segment = np.zeros(stop - start, dtype=y.dtype)
    lo, hi = max(start, 0), min(stop, y.size)
    if hi > lo:
        segment[lo - start : hi - start] = y[lo:hi]
    return segment


def stft_frames(y: np.ndarray, n_fft: int, hop: int, first: int, last: int) -> np.ndarray:
    """Frames [first, last) of `librosa.stft(y, n_fft=n_fft, hop_length=hop)`."""
    segment = centred_segment(y, n_fft, hop, first, last)
    return librosa.stft(segment, n_fft=n_fft, hop_length=hop, center=False)


def power_spectrogram(y: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    """`np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop)) ** 2`."""
    total = frame_count(y.size, hop)
    out = np.empty((n_fft // 2 + 1, total), dtype=np.float32)
    for first in range(0, total, BLOCK_FRAMES):
        last = min(total, first + BLOCK_FRAMES)
        out[:, first:last] = np.abs(stft_frames(y, n_fft, hop, first, last)) ** 2
    return out


def onset_strength(y: np.ndarray, sr: int, hop: int, **mel_options: float) -> np.ndarray:
    """`librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop, **mel_options)`."""
    mel_options.setdefault("fmax", 0.5 * sr)
    basis = librosa.filters.mel(sr=sr, n_fft=ONSET_N_FFT, **mel_options)
    total = frame_count(y.size, hop)
    mel = np.empty((basis.shape[0], total), dtype=np.float32)
    for first in range(0, total, BLOCK_FRAMES):
        last = min(total, first + BLOCK_FRAMES)
        power = np.abs(stft_frames(y, ONSET_N_FFT, hop, first, last)) ** 2
        mel[:, first:last] = np.einsum("...ft,mf->...mt", power, basis, optimize=True)
    return librosa.onset.onset_strength(
        S=librosa.power_to_db(mel), sr=sr, hop_length=hop, n_fft=ONSET_N_FFT
    )


def _harmonic_spectrum(spectrum: np.ndarray) -> np.ndarray:
    """The harmonic half of `librosa.decompose.hpss` (soft mask, power 2, margin 1)."""
    magnitude, phase = librosa.magphase(spectrum)
    harmonic = np.empty_like(magnitude)
    scipy.ndimage.median_filter(magnitude, size=(1, HPSS_KERNEL), mode="reflect", output=harmonic)
    percussive = np.empty_like(magnitude)
    scipy.ndimage.median_filter(magnitude, size=(HPSS_KERNEL, 1), mode="reflect", output=percussive)
    mask = librosa.util.softmask(harmonic, percussive, power=2.0, split_zeros=True)
    return (magnitude * mask) * phase


def harmonic(y: np.ndarray) -> np.ndarray:
    """`librosa.effects.harmonic(y)`. Each block of output samples is resynthesised from the
    frames that cover it, and those frames are median-filtered with the kernel's reach of
    frames on each side, so every value equals the whole-signal one."""
    total = frame_count(y.size, HPSS_HOP)
    reach = HPSS_KERNEL // 2
    overlap = -(-HPSS_N_FFT // HPSS_HOP)
    pad = HPSS_N_FFT // 2
    out = np.empty_like(y)
    for first in range(0, total, BLOCK_FRAMES):
        last = min(total, first + BLOCK_FRAMES)
        synth_first, synth_last = max(0, first - overlap), min(total, last + overlap)
        lo, hi = max(0, synth_first - reach), min(total, synth_last + reach)
        kept = _harmonic_spectrum(stft_frames(y, HPSS_N_FFT, HPSS_HOP, lo, hi))
        segment = librosa.istft(
            kept[:, synth_first - lo : synth_last - lo],
            n_fft=HPSS_N_FFT,
            hop_length=HPSS_HOP,
            center=False,
            dtype=y.dtype,
        )
        begin, end = first * HPSS_HOP, min(y.size, last * HPSS_HOP)
        offset = synth_first * HPSS_HOP - pad
        out[begin:end] = segment[begin - offset : end - offset]
    return out


def welch(x: np.ndarray, fs: float, nperseg: int) -> tuple[np.ndarray, np.ndarray]:
    """`scipy.signal.welch(x, fs, nperseg=nperseg)` for 1-D real input (Hann window, half
    overlap, constant detrend, density, mean), with scipy's own segment transform run a block of
    segments at a time: scipy transforms every segment at once, several copies of the signal.
    The per-segment powers fill one matrix in scipy's layout and are averaged the same way, so
    the result is bit-identical (tests/analysis/test_spectral.py)."""
    nperseg = min(nperseg, x.size)
    noverlap = nperseg // 2
    transform = ShortTimeFFT(
        get_window("hann", nperseg),
        nperseg - noverlap,
        fs,
        fft_mode="onesided",
        mfft=nperseg,
        scale_to="psd",
        phase_shift=None,
    )
    segments = (x.size - noverlap) // transform.hop
    powers = np.empty((transform.f.size, segments), dtype=np.float64)
    for first in range(0, segments, WELCH_BLOCK_SEGMENTS):
        last = min(segments, first + WELCH_BLOCK_SEGMENTS)
        powers[:, first:last] = transform.spectrogram(
            x, x, detr="constant", p0=first, p1=last, k_offset=nperseg // 2
        )
    powers[1 : -1 if nperseg % 2 == 0 else None] *= 2
    density = powers.mean(axis=-1) if segments > 1 else powers[:, 0]
    return transform.f, density.astype(np.result_type(x, np.complex64)).real
