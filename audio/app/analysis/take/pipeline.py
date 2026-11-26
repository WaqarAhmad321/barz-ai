import librosa
import numpy as np
import soxr
from scipy import signal as sps

from app.analysis.beat.grid import BEATS_PER_MEASURE, track_beats
from app.analysis.beat.schemas import TempoCandidateOut
from app.analysis.beat.tempo import estimate_tempo
from app.analysis.measure import frame_rms, power_to_db
from app.analysis.models import OutputFile, Status
from app.analysis.take import quality as q
from app.analysis.take.bleed import measure_bleed
from app.analysis.take.breaths import find_breaths
from app.analysis.take.frames import FRAME_S, HOP, RATE, FrameFeatures, frame_features
from app.analysis.take.pitch import PitchResult, analyse_pitch, in_key_pct, note_name
from app.analysis.take.schemas import (
    BleedOut,
    BreathOut,
    ClipEvent,
    Clipping,
    Hum,
    LevelConsistency,
    LevelSpan,
    NucleusOut,
    Pitch,
    PitchNote,
    PitchRange,
    PlosiveEvent,
    Plosives,
    Quality,
    QualityMetric,
    Sibilance,
    SibilanceEvent,
    Span,
    TakeSignalRequest,
    TakeSignalResponse,
    TakeTempo,
)
from app.analysis.take.syllables import Nucleus, find_nuclei
from app.analysis.version import ANALYZER_VERSION, params_hash
from app.core import loudness
from app.core.audio_files import read_mono, write_json_output
from app.core.context import CallContext
from app.core.storage import require_distinct_keys

MS = 1000.0
SEARCH_AROUND_OFFSET_S = 3.0
SEARCH_CONTAINS_BEAT_S = 30.0
CLARITY_HIGH_HZ = (2000.0, 8000.0)
CLARITY_LOW_HZ = (100.0, 2000.0)
LOSSY_CLIP_NOTE = "The upload is lossy; decoders overshoot full scale, so clipping is a hint."
NO_NOISE_FLOOR_NOTE = "Noise floor needs 2 seconds without vocal; this take has less."
NO_VOCAL_NOTE = "No vocal was found in this take."
LEVEL_DRIFT_LU = (6.0, 10.0)


def _ms(seconds: float) -> float:
    return round(seconds * MS, 1)


def _per_minute(count: int, duration_s: float) -> float:
    return round(count / max(duration_s / 60.0, 1e-9), 2)


def _clarity_ratio(x48: np.ndarray) -> np.ndarray:
    hop = int(FRAME_S * q.RATE)
    levels = []
    for band in (CLARITY_HIGH_HZ, CLARITY_LOW_HZ):
        sos = sps.butter(4, band, btype="band", fs=q.RATE, output="sos")
        levels.append(power_to_db(frame_rms(sps.sosfilt(sos, x48), hop) ** 2))
    count = min(level.size for level in levels)
    return levels[0][:count] - levels[1][:count]


def _round(value: float | None, digits: int = 2) -> float | None:
    return round(value, digits) if value is not None else None


def _take_tempo(y16: np.ndarray) -> TakeTempo | None:
    oenv = librosa.onset.onset_strength(y=y16, sr=RATE, hop_length=HOP)
    estimate = estimate_tempo(oenv, RATE / HOP, None)
    grid = track_beats(oenv, RATE, HOP, estimate.bpm, y16, hint=False)
    if grid.beats_s.size < BEATS_PER_MEASURE:
        return None
    return TakeTempo(
        source="estimated_from_take",
        bpm=round(60.0 / grid.period_s, 2),
        confidence=round(estimate.confidence, 3),
        candidates=[
            TempoCandidateOut(bpm=round(c.bpm, 2), score=round(c.score, 3))
            for c in estimate.candidates
        ],
        beats_ms=[_ms(t) for t in grid.beats_s],
        downbeats_ms=[_ms(t) for t in grid.beats_s[::BEATS_PER_MEASURE]],
    )


def run_take_signal(request: TakeSignalRequest, ctx: CallContext) -> TakeSignalResponse:
    beat_inputs = [request.beat.processing_key] if request.beat else []
    require_distinct_keys([request.input_key, *beat_inputs], [request.outputs.data])
    with ctx.step("read"):
        x48, rate = read_mono(ctx.storage.input_path(request.input_key))
        beat_path = ctx.storage.input_path(request.beat.processing_key) if request.beat else None
    duration_s = x48.size / rate
    ctx.log(input_duration_ms=round(duration_s * MS))
    y16 = np.asarray(soxr.resample(x48, rate, RATE), dtype=np.float32)
    with ctx.step("frames"):
        frames = frame_features(y16)
    with ctx.step("syllables"):
        nuclei = find_nuclei(y16, frames)
        breaths = find_breaths(y16, frames)
    with ctx.step("pitch"):
        pitch = analyse_pitch(y16, frames)
    bleed, take_tempo = None, None
    if request.beat is not None and beat_path is not None:
        with ctx.step("bleed"):
            beat_mono, beat_rate = read_mono(beat_path)
            beat16 = np.asarray(soxr.resample(beat_mono, beat_rate, RATE), dtype=np.float32)
            search = (
                SEARCH_CONTAINS_BEAT_S if request.beat.contains_beat else SEARCH_AROUND_OFFSET_S
            )
            measured = measure_bleed(
                y16,
                beat16,
                frames,
                request.beat.offset_ms,
                search,
                q.active_level_dbfs(x48, frames),
            )
            difference = (
                round(measured.measured_offset_ms - request.beat.offset_ms, 2)
                if measured.measured_offset_ms is not None
                else None
            )
            bleed = BleedOut(
                detected=measured.detected,
                level_db=measured.level_db,
                measured_offset_ms=measured.measured_offset_ms,
                offset_difference_ms=difference,
                normalised_peak=measured.normalised_peak,
                peak_to_median=measured.peak_to_median,
                confidence=measured.confidence,
                searched_ms=search * MS,
                status=q.status(measured.level_db, -30, -20, higher_is_worse=True),
            )
    else:
        with ctx.step("take_tempo"):
            take_tempo = _take_tempo(y16)
    with ctx.step("quality"):
        quality, level_windows = _quality(
            x48, frames, nuclei, pitch, bleed, request.original_lossless, duration_s
        )
    key = (
        (request.beat.key.pitch_class, request.beat.key.mode, request.beat.key.confidence)
        if request.beat and request.beat.key
        else None
    )
    with ctx.step("write_data"):
        data = write_json_output(
            ctx.storage,
            request.outputs.data,
            {
                "version": 1,
                "hop_ms": round(FRAME_S * MS, 3),
                "intensity_db": [round(float(v), 1) for v in frames.rms_db],
                "clarity_ratio_db": [round(float(v), 1) for v in _clarity_ratio(x48)],
                "pitch_contour": [[_ms(t), round(f, 2)] for t, f in pitch.contour],
                "level_windows_lufs": level_windows,
            },
        )
    notes = [
        PitchNote(
            start_ms=_ms(n.start_s),
            end_ms=_ms(n.end_s),
            midi=n.midi,
            name=note_name(n.midi),
            cents_off=n.cents_off,
        )
        for n in pitch.notes
    ]
    return TakeSignalResponse(
        analysis_id=request.analysis_id,
        analyzer_version=ANALYZER_VERSION,
        params_hash=params_hash(
            "take_signal",
            {
                "beat": request.beat.model_dump() if request.beat else None,
                "original_lossless": request.original_lossless,
            },
        ),
        duration_ms=round(duration_s * MS),
        quality=quality,
        activity=[Span(start_ms=_ms(r.start_s), end_ms=_ms(r.end_s)) for r in frames.regions],
        nuclei=[
            NucleusOut(
                peak_ms=_ms(n.peak_s),
                vowel_onset_ms=_ms(n.vowel_onset_s),
                intensity_db=round(n.intensity_db, 1),
            )
            for n in nuclei
        ],
        breaths=[
            BreathOut(start_ms=_ms(b.start_s), end_ms=_ms(b.end_s), level_db=round(b.level_db, 1))
            for b in breaths
        ],
        pitch=Pitch(
            has_sung_parts=pitch.has_sung_parts,
            sung_s=round(pitch.sung_s, 2),
            notes=notes if pitch.has_sung_parts else [],
            stability_cents=(
                round(float(np.median([n.spread_cents for n in pitch.notes])), 1)
                if pitch.has_sung_parts and pitch.notes
                else None
            ),
            range=(
                PitchRange(
                    low_midi=min(n.midi for n in notes),
                    high_midi=max(n.midi for n in notes),
                    low_name=note_name(min(n.midi for n in notes)),
                    high_name=note_name(max(n.midi for n in notes)),
                )
                if pitch.has_sung_parts and notes
                else None
            ),
            in_key_pct=in_key_pct(pitch.notes, key) if pitch.has_sung_parts else None,
        ),
        bleed=bleed,
        bleed_skipped_reason=None if request.beat else "no_beat",
        take_tempo=take_tempo,
        data_file=OutputFile(
            key=data.key, bytes=data.bytes, sha256=data.sha256, mime="application/json", ext="json"
        ),
    )


def _metrics(model: Quality) -> list[QualityMetric]:
    """The per-take numbers an A/B view compares, each with its status and direction."""
    rows = (
        ("integrated_lufs", model.integrated_lufs, "LUFS", "level", False),
        ("true_peak_dbtp", model.true_peak_dbtp, "dBTP", "true_peak", True),
        ("clipped_sample_ratio", model.clipped_sample_ratio, "ratio", "clipping", True),
        ("noise_floor_dbfs", model.noise_floor_dbfs, "dBFS", "noise_floor", True),
        ("snr_db", model.snr_db, "dB", "snr", False),
        ("hum_prominence_db", model.hum.prominence_db, "dB", "hum", True),
        ("dc_offset", abs(model.dc_offset), "ratio", "dc_offset", True),
        ("plosives_per_minute", model.plosives.per_minute, "/min", "plosives", True),
        ("sibilance_per_minute", model.sibilance.per_minute, "/min", "sibilance", True),
        ("bandwidth_hz", model.bandwidth_hz, "Hz", "bandwidth", False),
        ("level_drift_lu", model.level_consistency.drift_lu, "LU", "level_consistency", True),
    )
    return [
        QualityMetric(
            metric=name, value=value, unit=unit, status=model.statuses[key], lower_is_better=lower
        )
        for name, value, unit, key, lower in rows
    ]


def _quality(
    x48: np.ndarray,
    frames: FrameFeatures,
    nuclei: list[Nucleus],
    pitch: PitchResult,
    bleed: BleedOut | None,
    lossless: bool,
    duration_s: float,
) -> tuple[Quality, list[float | None]]:
    notes: list[str] = []
    vocal_found = bool(frames.regions)
    if not vocal_found:
        notes.append(NO_VOCAL_NOTE)
    integrated = loudness.integrated_lufs(x48, q.RATE)
    true_peak = loudness.true_peak_dbtp(x48)
    sample_peak = loudness.sample_peak_dbfs(x48)
    active = q.active_level_dbfs(x48, frames)
    floor, _ = q.noise_floor_dbfs(x48, frames)
    if floor is None:
        notes.append(NO_NOISE_FLOOR_NOTE)
    snr = active - floor if active is not None and floor is not None else None
    crest = sample_peak - active if active is not None else None
    clips, clip_ratio = q.clipping(x48)
    clip_status: Status = "ok"
    if clips.count:
        clip_status = "problem" if lossless else "check"
    dc = float(np.mean(x48))
    hum_family, hum_level, hum_prominence = q.hum(x48, frames)
    onsets = np.array([n.vowel_onset_s for n in nuclei])
    plosives = q.plosives(x48, frames, onsets)
    sib = q.sibilance(x48, frames)
    freqs, psd = q.active_spectrum(x48, frames)
    bandwidth = q.bandwidth_hz(freqs, psd)
    consistency = q.level_consistency(x48, frames)
    statuses: dict[str, Status] = {
        "true_peak": "problem" if clips.count else q.status(true_peak, -1, 0, higher_is_worse=True),
        "clipping": clip_status,
        "level": q.status(sample_peak, -24, -36, higher_is_worse=False),
        "noise_floor": q.status(floor, -60, -50, higher_is_worse=True),
        "snr": q.status(snr, 30, 20, higher_is_worse=False),
        "hum": q.status(hum_prominence, 10, 20, higher_is_worse=True),
        "dc_offset": q.status(abs(dc), 0.005, 0.02, higher_is_worse=True),
        "plosives": q.status(_per_minute(plosives.count, duration_s), 2, 6, higher_is_worse=True),
        "sibilance": q.status(
            _per_minute(sib.events.count, duration_s), 6, 12, higher_is_worse=True
        ),
        "bandwidth": q.status(bandwidth, 12_000, 7_500, higher_is_worse=False),
        "level_consistency": q.status(consistency.drift_lu, *LEVEL_DRIFT_LU, higher_is_worse=True),
    }
    if clips.count and not lossless:
        notes.append(LOSSY_CLIP_NOTE)
        statuses["true_peak"] = "check"
    if bleed is not None:
        statuses["bleed"] = bleed.status
    room = q.room_decay_db_per_s(x48, frames, floor)
    model = Quality(
        vocal_found=vocal_found,
        integrated_lufs=_round(integrated),
        active_level_dbfs=_round(active),
        noise_floor_dbfs=_round(floor),
        snr_db=_round(snr),
        true_peak_dbtp=round(true_peak, 2),
        sample_peak_dbfs=round(sample_peak, 2),
        crest_factor_db=_round(crest),
        clipped_sample_ratio=round(clip_ratio, 9),
        dc_offset=round(dc, 5),
        f0_median_hz=_round(pitch.f0_median_hz, 1),
        f0_p10_hz=_round(pitch.f0_p10_hz, 1),
        bandwidth_hz=round(bandwidth, 0),
        room_decay_db_per_s=_round(room, 1),
        spectrum_third_octave_db=q.third_octave_db(freqs, psd),
        clipping=Clipping(
            count=clips.count,
            events=[
                ClipEvent(time_ms=_ms(e.time_s), duration_ms=_ms(e.duration_s))
                for e in clips.events
            ],
            clipped_sample_ratio=round(clip_ratio, 9),
            status=clip_status,
            note=LOSSY_CLIP_NOTE if clips.count and not lossless else None,
        ),
        hum=Hum(
            freq_hz=int(hum_family) if hum_family else None,  # type: ignore[arg-type]
            level_dbfs=_round(hum_level, 1),
            prominence_db=round(hum_prominence, 1),
            status=statuses["hum"],
        ),
        plosives=Plosives(
            count=plosives.count,
            per_minute=_per_minute(plosives.count, duration_s),
            events=[
                PlosiveEvent(time_ms=_ms(e.time_s), low_band_peak_db=round(e.value_db, 1))
                for e in plosives.events
            ],
            status=statuses["plosives"],
        ),
        sibilance=Sibilance(
            ratio_p95_db=_round(sib.ratio_p95_db, 1),
            peak_hz=_round(sib.peak_hz, 0),
            count=sib.events.count,
            per_minute=_per_minute(sib.events.count, duration_s),
            events=[
                SibilanceEvent(
                    time_ms=_ms(e.time_s),
                    duration_ms=_ms(e.duration_s),
                    ratio_db=round(e.value_db, 1),
                )
                for e in sib.events.events
            ],
            status=statuses["sibilance"],
        ),
        level_consistency=LevelConsistency(
            window_ms=int(q.LEVEL_WINDOW_S * MS),
            hop_ms=int(q.LEVEL_HOP_S * MS),
            drift_lu=_round(consistency.drift_lu),
            spans=[
                LevelSpan(start_ms=_ms(s), end_ms=_ms(e), kind=kind, delta_lu=round(d, 2))  # type: ignore[arg-type]
                for s, e, kind, d in consistency.spans
            ],
            status=statuses["level_consistency"],
        ),
        statuses=statuses,
        metrics=[],
        notes=notes,
    )
    metrics = _metrics(model)
    if bleed is not None:
        metrics.append(
            QualityMetric(
                metric="bleed_level_db",
                value=bleed.level_db,
                unit="dB",
                status=bleed.status,
                lower_is_better=True,
            )
        )
    return model.model_copy(update={"metrics": metrics}), consistency.window_lufs
