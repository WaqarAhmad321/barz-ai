import math

import librosa
import numpy as np
import soxr

from app.analysis.beat import energy as beat_energy
from app.analysis.beat.grid import BEATS_PER_MEASURE, Grid, score_downbeat, track_beats
from app.analysis.beat.key import camelot, estimate_key, key_name, weighted_chroma
from app.analysis.beat.schemas import (
    BeatAnalysisRequest,
    BeatAnalysisResponse,
    BeatGrid,
    BeatLoudness,
    Energy,
    Key,
    KeyRef,
    SectionOut,
    Tempo,
    TempoCandidateOut,
)
from app.analysis.beat.sections import build_sections
from app.analysis.beat.tempo import estimate_tempo
from app.analysis.models import OutputFile
from app.analysis.version import ANALYZER_VERSION, params_hash
from app.core import loudness
from app.core.audio_files import read_audio, write_json_output
from app.core.context import CallContext
from app.core.errors import ErrorCode, ServiceError
from app.core.storage import require_distinct_keys

ANALYSIS_RATE = 22_050
HOP = 256
N_FFT = 2048
LOW_ONSET_MELS = 16
LOW_ONSET_FMAX_HZ = 200.0
MFCC_COUNT = 13
CURVE_HOP_MS = 100
MS = 1000.0
MIN_DURATION_S = 5.0


def _ms(values: np.ndarray, digits: int = 1) -> list[float]:
    return [round(float(v) * MS, digits) for v in values]


def _finite(values: np.ndarray, digits: int = 2) -> list[float | None]:
    return [round(float(v), digits) if math.isfinite(v) else None for v in values]


def _measure_features(
    chroma: np.ndarray, mfcc: np.ndarray, bounds: np.ndarray, fps: float
) -> np.ndarray:
    stacked = np.vstack([chroma[:, : mfcc.shape[1]], mfcc[:, : chroma.shape[1]]])
    columns = []
    for start, end in bounds:
        lo = min(stacked.shape[1] - 1, int(start * fps))
        hi = max(lo + 1, min(stacked.shape[1], int(end * fps)))
        columns.append(stacked[:, lo:hi].mean(axis=1))
    return np.array(columns).T


def _grid_out(grid: Grid, phase: int, confidence: float, shift: int) -> BeatGrid:
    downbeats = grid.beats_s[phase::BEATS_PER_MEASURE]
    return BeatGrid(
        beats_ms=_ms(grid.beats_s),
        downbeats_ms=_ms(downbeats),
        measure_count=int(downbeats.size),
        pickup_beats=phase,
        beat_period_ms=round(grid.period_s * MS, 3),
        constant_tempo=grid.constant_tempo,
        drift_ms=round(grid.drift_s * MS, 1),
        downbeat_confidence=round(confidence, 3),
        downbeat_shift=shift,
    )


def run_beat_analysis(request: BeatAnalysisRequest, ctx: CallContext) -> BeatAnalysisResponse:
    require_distinct_keys([request.input_key], [request.outputs.data])
    with ctx.step("read"):
        samples, rate = read_audio(ctx.storage.input_path(request.input_key))
    duration_s = samples.shape[0] / rate
    if duration_s < MIN_DURATION_S:
        raise ServiceError(ErrorCode.DURATION_OUT_OF_RANGE, "A beat must last at least 5 s.")
    ctx.log(input_duration_ms=round(duration_s * MS))
    with ctx.step("loudness"):
        power = loudness.k_weighted_power(samples, rate)
        short_term = loudness.windowed_lufs(power, rate, loudness.SHORT_TERM_WINDOW_S)
        beat_loudness = BeatLoudness(
            integrated_lufs=_round_or_none(loudness.integrated_lufs(samples, rate)),
            true_peak_dbtp=round(loudness.true_peak_dbtp(samples), 2),
            sample_peak_dbfs=round(loudness.sample_peak_dbfs(samples), 2),
            lra_lu=_round_or_none(loudness.loudness_range_lu(short_term)),
        )
    mono = np.asarray(soxr.resample(samples.mean(axis=1), rate, ANALYSIS_RATE), dtype=np.float32)
    del samples
    fps = ANALYSIS_RATE / HOP
    with ctx.step("tempo"):
        oenv = librosa.onset.onset_strength(y=mono, sr=ANALYSIS_RATE, hop_length=HOP)
        tempo = estimate_tempo(oenv, fps, request.hints.bpm)
    with ctx.step("grid"):
        grid = track_beats(oenv, ANALYSIS_RATE, HOP, tempo.bpm, mono, request.hints.bpm is not None)
    if grid.beats_s.size < BEATS_PER_MEASURE:
        raise ServiceError(ErrorCode.AUDIO_UNREADABLE, "No steady beat was found in this audio.")
    with ctx.step("key"):
        harmonic = librosa.effects.harmonic(mono)
        chroma = weighted_chroma(harmonic, ANALYSIS_RATE, HOP)
        key = estimate_key(chroma)
    with ctx.step("downbeat"):
        low_onset = librosa.onset.onset_strength(
            y=mono, sr=ANALYSIS_RATE, hop_length=HOP, n_mels=LOW_ONSET_MELS, fmax=LOW_ONSET_FMAX_HZ
        )
        downbeat = score_downbeat(grid.beats_s, low_onset, chroma, fps)
        phase = (downbeat.phase + request.hints.downbeat_shift) % BEATS_PER_MEASURE
        grid_out = _grid_out(grid, phase, downbeat.confidence, request.hints.downbeat_shift)
    downbeats_s = grid.beats_s[phase::BEATS_PER_MEASURE]
    with ctx.step("energy"):
        bounds = beat_energy.measure_bounds(downbeats_s, grid.period_s, mono.size / ANALYSIS_RATE)
        onset_times = librosa.onset.onset_detect(
            onset_envelope=oenv, sr=ANALYSIS_RATE, hop_length=HOP, units="time"
        )
        power_22k = loudness.k_weighted_power(mono, ANALYSIS_RATE)
        relative, energy_mean = beat_energy.measure_energy(
            bounds, power_22k, ANALYSIS_RATE, oenv, onset_times, fps
        )
        spec = np.abs(librosa.stft(mono, n_fft=N_FFT, hop_length=HOP)) ** 2
        freqs = librosa.fft_frequencies(sr=ANALYSIS_RATE, n_fft=N_FFT)
        vocal_room = beat_energy.vocal_band_density(spec, freqs, ANALYSIS_RATE, bounds, fps)
    with ctx.step("sections"):
        mfcc = librosa.feature.mfcc(
            S=librosa.power_to_db(librosa.feature.melspectrogram(S=spec, sr=ANALYSIS_RATE)),
            n_mfcc=MFCC_COUNT,
        )
        sections = build_sections(_measure_features(chroma, mfcc, bounds, fps), relative)
    with ctx.step("write_data"):
        data = write_json_output(
            ctx.storage,
            request.outputs.data,
            {
                "version": 1,
                "short_term_lufs": {
                    "window_ms": int(loudness.SHORT_TERM_WINDOW_S * MS),
                    "hop_ms": CURVE_HOP_MS,
                    "first_end_ms": int(loudness.SHORT_TERM_WINDOW_S * MS),
                    "values": _finite(short_term),
                },
                "onset_envelope": {
                    "hop_ms": round(HOP / ANALYSIS_RATE * MS, 3),
                    "values": _finite(oenv / max(float(oenv.max()), 1e-9), 3),
                },
            },
        )
    return BeatAnalysisResponse(
        analysis_id=request.analysis_id,
        analyzer_version=ANALYZER_VERSION,
        params_hash=params_hash("beat", request.hints.model_dump()),
        duration_ms=round(duration_s * MS),
        tempo=Tempo(
            bpm=round(60.0 / grid.period_s if request.hints.bpm is None else request.hints.bpm, 2),
            confidence=round(tempo.confidence, 3),
            candidates=[
                TempoCandidateOut(bpm=round(c.bpm, 2), score=round(c.score, 3))
                for c in tempo.candidates
            ],
            source="hint" if request.hints.bpm is not None else "detected",
        ),
        grid=grid_out,
        key=Key(
            pitch_class=key.best.pitch_class,
            mode=key.best.mode,  # type: ignore[arg-type]
            name=key_name(key.best.pitch_class, key.best.mode),
            camelot=camelot(key.best.pitch_class, key.best.mode),
            confidence=round(key.confidence, 3),
            runner_up=KeyRef(
                pitch_class=key.runner_up.pitch_class,
                mode=key.runner_up.mode,  # type: ignore[arg-type]
                name=key_name(key.runner_up.pitch_class, key.runner_up.mode),
                camelot=camelot(key.runner_up.pitch_class, key.runner_up.mode),
            ),
        ),
        loudness=beat_loudness,
        energy=Energy(
            per_measure=[round(float(e), 3) for e in relative], mean=round(energy_mean, 3)
        ),
        vocal_band_density=[round(float(v), 3) for v in vocal_room],
        sections=[SectionOut(**section.__dict__) for section in sections],
        data_file=OutputFile(
            key=data.key, bytes=data.bytes, sha256=data.sha256, mime="application/json", ext="json"
        ),
    )


def _round_or_none(value: float | None, digits: int = 2) -> float | None:
    return round(value, digits) if value is not None else None
