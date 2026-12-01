"""Generated audio with known answers. Every generator is deterministic (fixed seeds)."""

import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

SR = 48_000
SEED = 7


def silence(seconds: float, sr: int = SR) -> np.ndarray:
    return np.zeros(round(seconds * sr), dtype=np.float32)


def tone(freq: float, seconds: float, amplitude: float = 0.5, sr: int = SR) -> np.ndarray:
    t = np.arange(round(seconds * sr)) / sr
    return (amplitude * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def vibrato_tone(
    freq: float, seconds: float, depth_cents: float, rate_hz: float, sr: int = SR
) -> np.ndarray:
    t = np.arange(round(seconds * sr)) / sr
    inst = freq * 2 ** (depth_cents / 1200 * np.sin(2 * np.pi * rate_hz * t))
    phase = 2 * np.pi * np.cumsum(inst) / sr
    return (0.4 * np.sin(phase)).astype(np.float32)


def white_noise(seconds: float, amplitude: float, seed: int = SEED, sr: int = SR) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return (amplitude * rng.standard_normal(round(seconds * sr))).astype(np.float32)


def pink_noise(seconds: float, seed: int = SEED, sr: int = SR) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = round(seconds * sr)
    spectrum = np.fft.rfft(rng.standard_normal(n))
    freqs = np.fft.rfftfreq(n, 1 / sr)
    spectrum[1:] /= np.sqrt(freqs[1:])
    spectrum[0] = 0
    pink = np.fft.irfft(spectrum, n)
    return (pink / np.abs(pink).max() * 0.5).astype(np.float32)


def bandpass(x: np.ndarray, low: float, high: float, sr: int = SR, order: int = 4) -> np.ndarray:
    sos = signal.butter(order, [low, high], btype="band", fs=sr, output="sos")
    return signal.sosfilt(sos, x).astype(np.float32)


def lowpass(x: np.ndarray, cutoff: float, sr: int = SR, order: int = 8) -> np.ndarray:
    sos = signal.butter(order, cutoff, btype="low", fs=sr, output="sos")
    return signal.sosfiltfilt(sos, x).astype(np.float32)


def place(target: np.ndarray, sound: np.ndarray, at_s: float, sr: int = SR) -> None:
    start = round(at_s * sr)
    end = min(target.size, start + sound.size)
    if start < target.size:
        target[start:end] += sound[: end - start]


def click(seconds: float = 0.01, freq: float = 2000.0, sr: int = SR) -> np.ndarray:
    n = round(seconds * sr)
    envelope = np.exp(-np.arange(n) / (n / 5))
    return (np.sin(2 * np.pi * freq * np.arange(n) / sr) * envelope).astype(np.float32)


def kick(sr: int = SR) -> np.ndarray:
    n = int(0.25 * sr)
    t = np.arange(n) / sr
    freq = 50 + 100 * np.exp(-t * 30)
    phase = 2 * np.pi * np.cumsum(freq) / sr
    return (np.sin(phase) * np.exp(-t * 12)).astype(np.float32)


def snare(seed: int = SEED, sr: int = SR) -> np.ndarray:
    n = int(0.15 * sr)
    t = np.arange(n) / sr
    rng = np.random.default_rng(seed)
    body = 0.4 * np.sin(2 * np.pi * 190 * t) + rng.standard_normal(n) * 0.5
    return (bandpass(body.astype(np.float32), 150, 8000, sr) * np.exp(-t * 25)).astype(np.float32)


def hat(seed: int = SEED, sr: int = SR) -> np.ndarray:
    n = int(0.04 * sr)
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n).astype(np.float32)
    return (bandpass(noise, 6000, 14000, sr) * np.exp(-np.arange(n) / (n / 6)) * 0.3).astype(
        np.float32
    )


def click_track(
    bpm: float,
    seconds: float,
    *,
    start_s: float = 0.5,
    accent_every: int = 4,
    tempo_wobble: float = 0.0,
    sr: int = SR,
) -> tuple[np.ndarray, list[float]]:
    """Clicks on every beat, louder low click on every `accent_every`th; returns beat times."""
    out = silence(seconds, sr)
    times: list[float] = []
    t = start_s
    index = 0
    while t < seconds - 0.05:
        times.append(t)
        if index % accent_every == 0:
            place(out, 0.9 * kick(sr)[: int(0.08 * sr)], t, sr)
            place(out, 0.6 * click(freq=1000, sr=sr), t, sr)
        else:
            place(out, 0.5 * click(sr=sr), t, sr)
        period = 60.0 / bpm
        if tempo_wobble:
            period *= 1 + tempo_wobble * np.sin(2 * np.pi * index / 32)
        t += period
        index += 1
    return out, times


def drum_pattern(
    bpm: float,
    measures: int,
    *,
    kicks: tuple[float, ...],
    snares: tuple[float, ...],
    hats_per_beat: int,
    start_s: float = 0.0,
    pickup_beats: int = 0,
    sr: int = SR,
) -> tuple[np.ndarray, list[float]]:
    """A 4/4 loop; kick/snare positions are in beats within the measure. Returns downbeats."""
    beat_s = 60.0 / bpm
    total = start_s + (pickup_beats + measures * 4) * beat_s + 1.0
    out = silence(total, sr)
    k, s, h = kick(sr), snare(sr=sr), hat(sr=sr)
    downbeats: list[float] = []
    for beat in range(pickup_beats):
        place(out, 0.6 * s, start_s + beat * beat_s, sr)
    origin = start_s + pickup_beats * beat_s
    for measure in range(measures):
        m0 = origin + measure * 4 * beat_s
        downbeats.append(m0)
        for position in kicks:
            place(out, 0.9 * k, m0 + position * beat_s, sr)
        for position in snares:
            place(out, 0.7 * s, m0 + position * beat_s, sr)
        for index in range(4 * hats_per_beat):
            accent = 1.0 if index % hats_per_beat == 0 else 0.6
            place(out, accent * h, m0 + index * beat_s / hats_per_beat, sr)
    return out, downbeats


def write_wav(path: Path, samples: np.ndarray, sr: int = SR, subtype: str = "PCM_16") -> Path:
    sf.write(path, samples, sr, subtype=subtype)
    return path


def ffmpeg_encode(source: Path, target: Path, *args: str) -> Path:
    subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(source), *args, str(target)],
        check=True,
    )
    return target


def db_to_amp(db: float) -> float:
    return float(10 ** (db / 20))


MINOR_PROGRESSION = ((0, "minor"), (5, "minor"), (0, "minor"), (7, "major"))
MAJOR_PROGRESSION = ((0, "major"), (5, "major"), (7, "major"), (0, "major"))
RELATIVE_PROGRESSION = ((0, "minor"), (8, "major"), (3, "major"), (10, "major"))


def midi_to_hz(midi: float) -> float:
    return float(440.0 * 2 ** ((midi - 69) / 12))


def _note(freq: float, seconds: float, amplitude: float, sr: int) -> np.ndarray:
    n = round(seconds * sr)
    t = np.arange(n) / sr
    tone_sum = sum((0.6**h) * np.sin(2 * np.pi * freq * (h + 1) * t) for h in range(4))
    envelope = np.minimum(1.0, t / 0.01) * np.exp(-t * 1.5)
    return (amplitude * tone_sum * envelope).astype(np.float32)


def chord_progression(
    tonic_pc: int,
    mode: str,
    *,
    measures: int = 8,
    bpm: float = 90.0,
    progression: tuple[tuple[int, str], ...] | None = None,
    sr: int = SR,
) -> np.ndarray:
    """Triads over an 808 bass on each chord root, one chord per measure, around a tonic."""
    if progression is None:
        progression = MINOR_PROGRESSION if mode == "minor" else MAJOR_PROGRESSION
    measure_s = 4 * 60.0 / bpm
    out = silence(measures * measure_s + 1.0, sr)
    for m in range(measures):
        offset, quality = progression[m % len(progression)]
        root = 48 + (tonic_pc + offset) % 12
        third = 3 if quality == "minor" else 4
        for interval in (0, third, 7):
            place(
                out, _note(midi_to_hz(root + interval + 12), measure_s, 0.12, sr), m * measure_s, sr
            )
        bass = 0.5 * np.sin(
            2 * np.pi * midi_to_hz(root - 12) * np.arange(round(measure_s * sr)) / sr
        )
        decay = np.exp(-np.arange(bass.size) / sr * 1.2)
        place(out, (bass * decay).astype(np.float32), m * measure_s, sr)
    return out


FORMANTS_A = ((700.0, 130.0), (1220.0, 70.0), (2600.0, 160.0))


def _formant_filter(
    x: np.ndarray, sr: int, formants: tuple[tuple[float, float], ...]
) -> np.ndarray:
    out = np.zeros_like(x)
    for freq, bandwidth in formants:
        b, a = signal.iirpeak(freq, freq / bandwidth, fs=sr)
        out += signal.lfilter(b, a, x)
    return out.astype(np.float32)


def vowel(f0: float, seconds: float, sr: int = SR, *, vibrato_cents: float = 0.0) -> np.ndarray:
    """Glottal pulse train through /a/ formants, 10 ms attack and 30 ms release."""
    n = round(seconds * sr)
    t = np.arange(n) / sr
    inst = f0 * 2 ** (vibrato_cents / 1200 * np.sin(2 * np.pi * 5.5 * t))
    phase = np.cumsum(inst) / sr
    pulses = np.diff(np.floor(phase), prepend=0.0).astype(np.float32)
    voiced = _formant_filter(signal.lfilter([1.0], [1.0, -0.95], pulses), sr, FORMANTS_A)
    voiced /= max(np.abs(voiced).max(), 1e-9)
    rng = np.random.default_rng(round(f0 * 10))
    aspiration = signal.sosfilt(
        signal.butter(2, 4000, btype="high", fs=sr, output="sos"), rng.standard_normal(n)
    )
    envelope = np.minimum(1.0, t / 0.01) * np.minimum(1.0, (seconds - t) / 0.03)
    shaped = (voiced + 0.02 * aspiration) * envelope
    return (shaped / max(np.abs(shaped).max(), 1e-9)).astype(np.float32)


def consonant_burst(seconds: float = 0.04, seed: int = SEED, sr: int = SR) -> np.ndarray:
    noise = white_noise(seconds, 1.0, seed, sr)
    burst = bandpass(noise, 2500, 7000, sr) * np.hanning(noise.size)
    return (burst / max(np.abs(burst).max(), 1e-9)).astype(np.float32)


def breath_noise(seconds: float = 0.35, seed: int = SEED, sr: int = SR) -> np.ndarray:
    noise = bandpass(white_noise(seconds, 1.0, seed, sr), 700, 5500, sr)
    return (noise * np.hanning(noise.size) / max(np.abs(noise).max(), 1e-9)).astype(np.float32)


def synthetic_take(
    vowel_onsets_s: list[float],
    *,
    seconds: float,
    syllable_s: float = 0.16,
    f0: float = 140.0,
    level: float = 0.3,
    breaths_s: tuple[float, ...] = (),
    noise_db: float = -70.0,
    seed: int = SEED,
    sr: int = SR,
) -> np.ndarray:
    """Voiced /a/ syllables whose vowels start at known times, each after a consonant burst."""
    out = white_noise(seconds, db_to_amp(noise_db), seed + 1, sr)
    for index, onset in enumerate(vowel_onsets_s):
        place(out, 0.25 * level * consonant_burst(seed=seed + index, sr=sr), onset - 0.045, sr)
        place(out, level * vowel(f0 * (1 + 0.03 * (index % 3)), syllable_s, sr), onset, sr)
    for index, start in enumerate(breaths_s):
        place(out, db_to_amp(-32) * breath_noise(seed=seed + 100 + index, sr=sr), start, sr)
    return out
