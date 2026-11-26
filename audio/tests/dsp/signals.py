"""Generated test signals with known content: tones, noise and a synthetic rap vocal."""

from dataclasses import dataclass

import numpy as np

from app.dsp.filters import Audio, Band, band_component, db_to_gain
from app.dsp.timeline import SESSION_RATE_HZ

SR = SESSION_RATE_HZ
FADE_MS = 20.0


def seconds(n: float) -> int:
    return round(n * SR)


def faded(x: Audio, fade_ms: float = FADE_MS) -> Audio:
    length = min(round(fade_ms * SR / 1000), x.shape[-1] // 2)
    if length == 0:
        return x
    ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(length) / length)
    out = np.array(x, dtype=np.float64)
    out[..., :length] *= ramp
    out[..., -length:] *= ramp[::-1]
    return out


def tone(freq_hz: float, peak_dbfs: float, duration_s: float, phase: float = 0.0) -> Audio:
    t = np.arange(seconds(duration_s)) / SR
    return faded(db_to_gain(peak_dbfs) * np.sin(2 * np.pi * freq_hz * t + phase))


def rms_scaled(x: Audio, rms_dbfs: float) -> Audio:
    rms = float(np.sqrt(np.mean(x**2)))
    return x * (db_to_gain(rms_dbfs) / rms)


def white_noise(rms_dbfs: float, duration_s: float, seed: int) -> Audio:
    rng = np.random.default_rng(seed)
    return rms_scaled(rng.standard_normal(seconds(duration_s)), rms_dbfs)


def band_noise(
    low_hz: float | None, high_hz: float | None, rms_dbfs: float, duration_s: float, seed: int
) -> Audio:
    rng = np.random.default_rng(seed)
    raw = band_component(rng.standard_normal(seconds(duration_s)), Band(low_hz, high_hz), SR)
    return rms_scaled(raw, rms_dbfs)


def band_level_db(x: Audio, low_hz: float, high_hz: float) -> float:
    """Energy in [low, high) from an FFT of the whole signal, as dB."""
    mono = np.atleast_2d(x).mean(axis=0)
    spectrum = np.abs(np.fft.rfft(mono)) ** 2
    freqs = np.fft.rfftfreq(mono.size, 1 / SR)
    energy = float(spectrum[(freqs >= low_hz) & (freqs < high_hz)].sum())
    return 10 * np.log10(max(energy, 1e-30))


def rms_db(x: Audio) -> float:
    return float(10 * np.log10(max(float(np.mean(np.asarray(x) ** 2)), 1e-30)))


def envelope(length: int, attack: int, release: int) -> Audio:
    env = np.ones(length)
    attack = min(attack, length // 2)
    release = min(release, length // 2)
    if attack:
        env[:attack] = 0.5 - 0.5 * np.cos(np.pi * np.arange(attack) / attack)
    if release:
        env[-release:] = (0.5 - 0.5 * np.cos(np.pi * np.arange(release) / release))[::-1]
    return env


def voiced(f0_hz: float, duration_s: float, rms_dbfs: float) -> Audio:
    """A harmonic series with a speech-like tilt, formant peaks and dispersed phases.

    Aligned phases would make a pulse train with a 20 dB crest; a real voice sits near 10-12 dB.
    """
    t = np.arange(seconds(duration_s)) / SR
    out = np.zeros_like(t)
    phases = np.random.default_rng(round(f0_hz * 1000)).uniform(0, 2 * np.pi, int(7000 // f0_hz))
    for k in range(1, int(7000 // f0_hz)):
        freq = k * f0_hz
        formant = sum(
            gain / (1 + ((freq - centre) / width) ** 2)
            for centre, width, gain in ((650, 120, 4.0), (1150, 150, 2.5), (2600, 250, 1.2))
        )
        out += (1.0 / k + formant / k) * np.sin(2 * np.pi * freq * t + phases[k])
    return rms_scaled(out, rms_dbfs)


@dataclass(frozen=True)
class Event:
    kind: str
    start: int
    end: int


@dataclass(frozen=True)
class SyntheticVocal:
    audio: Audio
    events: list[Event]

    def mask(self, kind: str) -> np.ndarray:
        out = np.zeros(self.audio.shape[-1], dtype=bool)
        for event in self.events:
            if event.kind == kind:
                out[event.start : event.end] = True
        return out


def synthetic_vocal(
    duration_s: float = 20.0,
    seed: int = 7,
    noise_dbfs: float | None = -62.0,
    sibilant_dbfs: float = -24.0,
    pops: bool = True,
    lead_silence_s: float = 1.5,
) -> SyntheticVocal:
    """Syllables of a voiced vowel at 120-170 Hz, sibilant bursts, pops, breaths and gaps."""
    rng = np.random.default_rng(seed)
    total = seconds(duration_s)
    audio = np.zeros(total)
    events: list[Event] = []
    position = seconds(lead_silence_s)
    phrase_end = position + seconds(3.0)
    while position < total - seconds(1.5):
        if position >= phrase_end:
            gap = seconds(0.6)
            breath_start = position + seconds(0.15)
            breath_len = seconds(0.3)
            breath = band_noise(1000, 6000, -42.0, breath_len / SR, int(rng.integers(1 << 30)))
            audio[breath_start : breath_start + breath_len] += breath * envelope(
                breath_len, 2400, 2400
            )
            events.append(Event("breath", breath_start, breath_start + breath_len))
            position += gap
            phrase_end = position + seconds(float(rng.uniform(2.5, 3.5)))
            continue
        syllable = seconds(float(rng.uniform(0.16, 0.28)))
        f0 = float(rng.uniform(120, 170))
        vowel = voiced(f0, syllable / SR, float(rng.uniform(-22, -16)))
        audio[position : position + syllable] += vowel * envelope(syllable, 480, 1440)
        events.append(Event("voiced", position, position + syllable))
        if rng.random() < 0.3:
            length = seconds(0.09)
            start = position + syllable
            hiss = band_noise(5000, 9500, sibilant_dbfs, length / SR, int(rng.integers(1 << 30)))
            audio[start : start + length] += hiss * envelope(length, 240, 960)
            events.append(Event("sibilant", start, start + length))
            syllable += length
        elif pops and rng.random() < 0.15:
            length = seconds(0.04)
            pop = band_noise(None, 140, -16.0, length / SR, int(rng.integers(1 << 30)))
            audio[position - length // 2 : position + length // 2] += pop * envelope(
                length, 48, 960
            )
            events.append(Event("pop", position - length // 2, position + length // 2))
        position += syllable + seconds(float(rng.uniform(0.03, 0.08)))
    if noise_dbfs is not None:
        audio += white_noise(noise_dbfs, duration_s, seed + 1)
    return SyntheticVocal(audio, events)


def click(at_sample: int, length: int) -> Audio:
    out = np.zeros(length)
    out[at_sample] = 0.5
    return out


def synthetic_beat(
    duration_s: float, bpm: float = 90.0, seed: int = 31, level_dbfs: float = -14.0
) -> Audio:
    """Stereo kick, snare, hats and a pad on a fixed grid."""
    rng = np.random.default_rng(seed)
    total = seconds(duration_s)
    beat = seconds(60.0 / bpm)
    t = np.arange(total) / SR
    out = np.zeros((2, total))
    pad = 0.08 * (np.sin(2 * np.pi * 110 * t) + 0.5 * np.sin(2 * np.pi * 164.8 * t))
    out += np.vstack([pad, np.roll(pad, 240)])
    kick_t = np.arange(seconds(0.35)) / SR
    kick = np.sin(2 * np.pi * (50 + 60 * np.exp(-kick_t * 30)) * kick_t) * np.exp(-kick_t * 9)
    snare_len = seconds(0.18)
    hat_len = seconds(0.04)
    for index, start in enumerate(range(0, total - seconds(0.4), beat)):
        if index % 2 == 0:
            out[:, start : start + kick.size] += 0.9 * kick
        else:
            snare = rng.standard_normal(snare_len) * np.exp(-np.arange(snare_len) / (0.04 * SR))
            out[:, start : start + snare_len] += 0.35 * snare
        for half in (0, beat // 2):
            hat = band_component(rng.standard_normal(hat_len), Band(7000, None), SR)
            hat *= np.exp(-np.arange(hat_len) / (0.008 * SR))
            out[:, start + half : start + half + hat_len] += 0.25 * hat
    return out * (db_to_gain(level_dbfs) / np.max(np.abs(out)))


VOWEL_FORMANTS: dict[str, tuple[tuple[float, float, float], ...]] = {
    "a": ((700, 130, 4.0), (1200, 150, 2.5), (2600, 250, 1.2)),
    "i": ((280, 60, 4.0), (2250, 200, 2.0), (2900, 250, 1.2)),
    "u": ((310, 60, 4.0), (870, 100, 1.5), (2250, 200, 0.6)),
    "m": ((250, 60, 5.0), (1000, 200, 0.3), (2200, 300, 0.2)),
}
VOWEL_TOP_HZ = 7000.0


def _formant_gain(freq: Audio | float, shape: str) -> Audio | float:
    return sum(
        gain / (1 + ((freq - centre) / width) ** 2) for centre, width, gain in VOWEL_FORMANTS[shape]
    )


def proximity_vowel(
    f0_hz: float, duration_s: float, shape: str, tilt: float, rms_dbfs: float = -20.0
) -> Audio:
    """A vowel with harmonics falling as 1/k^tilt: 1 for a voice at a distance, 1.5 to 2 for a
    close mic's proximity boost, where the fundamental dominates."""
    t = np.arange(seconds(duration_s)) / SR
    out = np.zeros_like(t)
    harmonics = int(VOWEL_TOP_HZ // f0_hz)
    phases = np.random.default_rng(round(f0_hz * 7)).uniform(0, 2 * np.pi, harmonics + 1)
    for k in range(1, harmonics):
        freq = k * f0_hz
        out += (
            (1.0 + _formant_gain(freq, shape)) / k**tilt * np.sin(2 * np.pi * freq * t + phases[k])
        )
    return rms_scaled(out, rms_dbfs)


def vibrato_vowel(
    f0_hz: float, depth: float, rate_hz: float, duration_s: float, tilt: float
) -> Audio:
    """An /a/ whose pitch swings f0 * (1 +- depth) at rate_hz."""
    t = np.arange(seconds(duration_s)) / SR
    pitch = f0_hz * (1 + depth * np.sin(2 * np.pi * rate_hz * t))
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    out = np.zeros_like(t)
    for k in range(1, int(VOWEL_TOP_HZ // (f0_hz * (1 + depth)))):
        out += (1.0 + _formant_gain(k * pitch, "a")) / k**tilt * np.sin(k * phase)
    return faded(rms_scaled(out, -20.0))


def syllables(
    f0s: list[float], tilt: float, seed: int, gap_s: tuple[float, float] = (0.03, 0.08)
) -> Audio:
    """Rap-like /a/ syllables of 0.16-0.28 s at the given pitches with gap_s silences between."""
    rng = np.random.default_rng(seed)
    parts = [np.zeros(seconds(0.5))]
    for f0 in f0s:
        length = seconds(float(rng.uniform(0.16, 0.28)))
        level = float(rng.uniform(-22.0, -16.0))
        vowel = proximity_vowel(f0, length / SR, "a", tilt, level)
        parts += [
            vowel * envelope(length, 480, 1440),
            np.zeros(seconds(float(rng.uniform(*gap_s)))),
        ]
    parts.append(np.zeros(seconds(0.5)))
    return np.concatenate(parts)


def pop_thump(length: int, peak: float, freq_hz: float, seed: int) -> Audio:
    """A damped low-frequency thump plus low-passed turbulence, like air hitting the capsule."""
    t = np.arange(length) / SR
    rng = np.random.default_rng(seed)
    thump = np.sin(2 * np.pi * freq_hz * t) * np.exp(-t * 40.0)
    turbulence = np.convolve(rng.standard_normal(length), np.hanning(200) / 100.0, mode="same")
    pop = thump + 0.3 * turbulence * np.exp(-t * 60.0)
    return peak * pop / np.max(np.abs(pop))


def popped_phrase(f0_hz: float, pop: str, peak: float, count: int = 4) -> SyntheticVocal:
    """Syllables, each followed by a 40 ms closure and a 50 ms pop that the next syllable starts
    5 ms into; `pop` is a thump frequency in Hz or "noise" for turbulence under 140 Hz."""
    audio = np.zeros(seconds(0.5 + count * 0.4 + 0.5))
    events: list[Event] = []
    position = seconds(0.5)
    for index in range(count):
        syllable = faded(proximity_vowel(f0_hz, 0.3, "a", 1.0), 10.0)
        audio[position : position + syllable.size] += syllable
        position += syllable.size + seconds(0.04)
        length = seconds(0.05)
        if pop == "noise":
            burst = band_noise(None, 140, -16.0, length / SR, index) * envelope(length, 48, 960)
            burst *= peak / np.max(np.abs(burst))
        else:
            burst = pop_thump(length, peak, float(pop), index)
        audio[position : position + length] += burst
        events.append(Event("pop", position, position + length))
        position += seconds(0.005)
    return SyntheticVocal(audio, events)
