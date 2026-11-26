"""The multi-track mix over the beat (spec §6.6): placement, gain staging, buses and ducking."""

import math
from dataclasses import dataclass, field

import numpy as np
from pedalboard import Delay, Plugin, Reverb

from app.dsp.chain import measured_reduction
from app.dsp.dynamic_band import (
    Ballistics,
    DynamicBandSettings,
    compressor_settings,
    dynamic_band,
    linked_compress,
)
from app.dsp.errors import DspError, DspErrorCode
from app.dsp.filters import WIDEBAND, Audio, Band, db_to_gain, highpass, lowpass, run_plugins
from app.dsp.meters import (
    ABSOLUTE_GATE_LUFS,
    active_level_db,
    block_loudness,
    frame_power,
    integrated_lufs,
    sample_peak_dbfs,
)
from app.dsp.models import BEAT_SOLO_ID, DelayBus, MixPlan, MixTrack, StageReport, TrackGain
from app.dsp.range import (
    RenderWindow,
    echo_decay_s,
    effect_preroll_s,
    full_window,
    range_window,
    reverb_decay_s,
)
from app.dsp.timeline import SESSION_RATE_HZ, ms_to_samples, seconds_to_samples

MAX_MIX_S = 600.0
MAX_TAIL_S = 4.0
CLIP_FADE_MS = 5.0
BEAT_TARGET_LUFS = -20.0
ACTIVE_BLOCK_RANGE_LU = 15.0
ACTIVE_BLOCK_PERCENTILE = 95
AUTO_GAIN_LIMIT_DB = 40.0
LEVEL_BLOCK_S = 0.4
GLUE_RATIO = 2.0
GLUE_ATTACK_MS = 10.0
GLUE_RELEASE_MS = 120.0
GLUE_ABOVE_ACTIVE_DB = 4.0
GLUE_RANGE_DB = 6.0
GLUE_MAX_REDUCTION_DB = 20.0
RETURN_HIGHPASS_HZ = 300.0
RETURN_FILTER_ORDER = 2
WIDE_DELAY_MS = 15.0
MAX_DELAY_S = 1.0
NOTE_BEATS: dict[str, float] = {
    "1/4": 1.0,
    "1/8": 0.5,
    "1/8d": 0.75,
    "1/4t": 2.0 / 3.0,
    "1/16": 0.25,
}
SECONDS_PER_MINUTE = 60.0
PRESENCE_BAND = Band(1000.0, 5000.0)
DUCK_DETECTOR = Ballistics(attack_ms=10.0, release_ms=40.0)
DUCK_BELOW_ACTIVE_DB = 18.0
DUCK_RATIO = 100.0
DUCK_KNEE_DB = 6.0
ECHO_DUCK_MAX_DB = 12.0
LISTEN_PEAK_DBFS = -1.0
GAIN_STEPS_PER_DB = 1000
REPORT_DECIMALS = 2


@dataclass(frozen=True)
class MixInputs:
    """Stems by track id, each (channels, samples) at 48 kHz from take time 0; the beat (2, n)."""

    stems: dict[str, Audio]
    beat: Audio | None


@dataclass(frozen=True)
class MixResult:
    audio: Audio
    window: RenderWindow
    length: int
    beat_gain_db: float | None
    track_gains: list[TrackGain]
    delay_time_s: float
    delay_synced: bool
    stage_report: list[StageReport] = field(default_factory=list)

    @property
    def playback_gain_db(self) -> float:
        return listen_gain_db(self.audio)


def listen_gain_db(audio: Audio) -> float:
    """Gain that keeps the listen copy's peak at or under -1 dBFS, rounded down to 0.001 dB so
    rounding never lifts it over."""
    peak = sample_peak_dbfs(audio)
    if peak is None:
        return 0.0
    return min(0.0, math.floor((LISTEN_PEAK_DBFS - peak) * GAIN_STEPS_PER_DB) / GAIN_STEPS_PER_DB)


def _round(value: float | None) -> float | None:
    return None if value is None else round(float(value), REPORT_DECIMALS)


def delay_time_s(delay: DelayBus) -> tuple[float, bool]:
    """Tempo-synced when a BPM and a note are given, else the millisecond time."""
    if delay.bpm is not None and delay.note is not None:
        synced = SECONDS_PER_MINUTE / delay.bpm * NOTE_BEATS[delay.note]
        return min(synced, MAX_DELAY_S), True
    return min(delay.ms / 1000.0, MAX_DELAY_S), False


@dataclass(frozen=True)
class Placement:
    base: int
    first: int
    last: int
    fades: bool

    @property
    def start(self) -> int:
        return self.base + self.first

    @property
    def end(self) -> int:
        return self.base + self.last


def placement(track: MixTrack, stem_length: int) -> Placement:
    first, last = 0, stem_length
    if track.clip is not None:
        first = min(ms_to_samples(track.clip.start_ms), stem_length)
        last = min(ms_to_samples(track.clip.end_ms), stem_length)
    return Placement(
        ms_to_samples(track.offset_ms + track.nudge_ms), first, last, track.clip is not None
    )


def place(stem: Audio, where: Placement, window_start: int, window_length: int) -> Audio:
    """The stem's audible part on the timeline window, with 5 ms raised-cosine clip fades."""
    data = np.atleast_2d(stem)
    out = np.zeros((data.shape[0], window_length))
    segment = data[:, where.first : where.last]
    if where.fades and segment.shape[-1] > 0:
        segment = segment.copy()
        fade = min(ms_to_samples(CLIP_FADE_MS), segment.shape[-1] // 2)
        if fade > 0:
            ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(fade) / fade)
            segment[:, :fade] *= ramp
            segment[:, -fade:] *= ramp[::-1]
    start = where.start - window_start
    lo, hi = max(start, 0), min(start + segment.shape[-1], window_length)
    if hi > lo:
        out[:, lo:hi] = segment[:, lo - start : hi - start]
    return out


def pan_gains(pan: float, channels: int) -> tuple[float, float]:
    """Constant power: mono sources sit at -3 dB per side in the centre, stereo at unity."""
    angle = (pan / 100.0 + 1.0) * np.pi / 4.0
    left, right = float(np.cos(angle)), float(np.sin(angle))
    if channels == 1:
        return left, right
    return left * np.sqrt(2.0), right * np.sqrt(2.0)


def to_stereo(placed: Audio, pan: float) -> Audio:
    left, right = pan_gains(pan, placed.shape[0])
    if placed.shape[0] == 1:
        return np.vstack([placed[0] * left, placed[0] * right])
    return np.vstack([placed[0] * left, placed[1] * right])


def _sends_active(plan: MixPlan) -> tuple[bool, bool]:
    reverb = any(not t.mute and t.sends.reverb_db is not None for t in plan.tracks)
    delay = any(not t.mute and t.sends.delay_db is not None for t in plan.tracks)
    return reverb, delay


def _effect_decays(plan: MixPlan) -> tuple[float | None, float | None]:
    reverb_on, delay_on = _sends_active(plan)
    time_s, _ = delay_time_s(plan.buses.delay)
    echo = echo_decay_s(time_s, plan.buses.delay.feedback) if delay_on else None
    reverb = plan.buses.reverb
    tail = reverb_decay_s(reverb.size, reverb.predelay_ms / 1000.0) if reverb_on else None
    return echo, tail


def timeline_length(plan: MixPlan, inputs: MixInputs) -> int:
    beat_end = 0 if inputs.beat is None else inputs.beat.shape[-1]
    vocal_end = 0
    for track in plan.tracks:
        if track.mute:
            continue
        where = placement(track, np.atleast_2d(inputs.stems[track.id]).shape[-1])
        vocal_end = max(vocal_end, where.end)
    echo, reverb = _effect_decays(plan)
    tails = [s for s in (echo, reverb) if s is not None]
    tail = seconds_to_samples(min(max(tails), MAX_TAIL_S)) if tails and vocal_end > 0 else 0
    return max(beat_end, vocal_end + tail)


def _beat_gain_db(plan: MixPlan, inputs: MixInputs) -> float | None:
    if inputs.beat is None:
        return None
    gain = plan.beat.gain_trim_db
    if plan.beat.auto_level:
        loudness = integrated_lufs(inputs.beat, SESSION_RATE_HZ)
        if loudness is not None:
            gain += float(
                np.clip(BEAT_TARGET_LUFS - loudness, -AUTO_GAIN_LIMIT_DB, AUTO_GAIN_LIMIT_DB)
            )
    return round(gain, 3)


def _active_blocks(loudness: Audio) -> np.ndarray:
    finite = np.isfinite(loudness) & (loudness >= ABSOLUTE_GATE_LUFS)
    if not np.any(finite):
        return finite
    top = float(np.percentile(loudness[finite], ACTIVE_BLOCK_PERCENTILE))
    return finite & (loudness >= top - ACTIVE_BLOCK_RANGE_LU)


def _track_gain(
    track: MixTrack,
    stem: Audio,
    length: int,
    beat_blocks: Audio | None,
) -> TrackGain:
    placed = place(stem, placement(track, np.atleast_2d(stem).shape[-1]), 0, length)
    stem_blocks = block_loudness(placed, SESSION_RATE_HZ)
    active = _active_blocks(stem_blocks)
    if not np.any(active):
        return TrackGain(
            track_id=track.id,
            auto_gain_db=None,
            effective_gain_db=round(track.gain_trim_db, 3),
            over_beat_lu=None,
            silent=True,
        )
    beat_active = None
    if beat_blocks is not None:
        beat_active = np.isfinite(beat_blocks) & (beat_blocks >= ABSOLUTE_GATE_LUFS)
    both = active if beat_active is None else active & beat_active
    if beat_blocks is not None and np.any(both):
        difference = float(np.median(beat_blocks[both] - stem_blocks[both]))
    else:
        difference = float(np.median(BEAT_TARGET_LUFS - stem_blocks[active]))
    auto = float(
        np.clip(difference + track.level_offset_lu, -AUTO_GAIN_LIMIT_DB, AUTO_GAIN_LIMIT_DB)
    )
    effective = auto + track.gain_trim_db if track.auto_level else track.gain_trim_db
    over = None
    if beat_blocks is not None and np.any(both):
        over = float(np.median(stem_blocks[both] + effective - beat_blocks[both]))
    return TrackGain(
        track_id=track.id,
        auto_gain_db=round(auto, 3),
        effective_gain_db=round(effective, 3),
        over_beat_lu=None if over is None else round(over, 3),
        silent=False,
    )


def gain_staging(
    plan: MixPlan, inputs: MixInputs, length: int
) -> tuple[float | None, dict[str, TrackGain]]:
    """Whole-song gains from full-length stems and the full beat, so every range agrees."""
    beat_gain = _beat_gain_db(plan, inputs)
    beat_blocks = None
    if inputs.beat is not None and beat_gain is not None:
        timeline_beat = np.zeros((inputs.beat.shape[0], length))
        usable = min(length, inputs.beat.shape[-1])
        timeline_beat[:, :usable] = inputs.beat[:, :usable] * db_to_gain(beat_gain)
        beat_blocks = block_loudness(timeline_beat, SESSION_RATE_HZ)
    gains = {
        track.id: _track_gain(track, inputs.stems[track.id], length, beat_blocks)
        for track in plan.tracks
    }
    return beat_gain, gains


def _audible(plan: MixPlan) -> tuple[list[MixTrack], bool]:
    solo = set(plan.solo)
    tracks = [t for t in plan.tracks if not t.mute and (not solo or t.id in solo)]
    beat = plan.beat.key is not None and not plan.beat.mute and (not solo or BEAT_SOLO_ID in solo)
    return tracks, beat


@dataclass
class _Buses:
    vocal: Audio
    reverb_send: Audio
    delay_send: Audio
    main_key: Audio


def _sum_tracks(
    tracks: list[MixTrack],
    inputs: MixInputs,
    gains: dict[str, TrackGain],
    window: RenderWindow,
) -> _Buses:
    width = window.window_length
    buses = _Buses(
        np.zeros((2, width)), np.zeros((2, width)), np.zeros((2, width)), np.zeros(width)
    )
    for track in tracks:
        stem = inputs.stems[track.id]
        where = placement(track, np.atleast_2d(stem).shape[-1])
        if where.end <= window.window_start or where.start >= window.window_end:
            continue
        placed = place(stem, where, window.window_start, width) * db_to_gain(
            gains[track.id].effective_gain_db
        )
        stereo = to_stereo(placed, track.pan)
        buses.vocal += stereo
        if track.sends.reverb_db is not None:
            buses.reverb_send += stereo * db_to_gain(track.sends.reverb_db)
        if track.sends.delay_db is not None:
            buses.delay_send += stereo * db_to_gain(track.sends.delay_db)
        if track.role == "main":
            buses.main_key += stereo.mean(axis=0)
    return buses


def _active_rms_db(x: Audio) -> float | None:
    return active_level_db(frame_power(x, seconds_to_samples(LEVEL_BLOCK_S)))


def _duck_settings(band: Band, threshold_db: float, depth_db: float) -> DynamicBandSettings:
    return DynamicBandSettings(
        band=band,
        detector_band=WIDEBAND,
        detector=DUCK_DETECTOR,
        threshold_db=threshold_db,
        ratio=DUCK_RATIO,
        depth_db=depth_db,
        knee_db=DUCK_KNEE_DB,
        lookahead_ms=0.0,
    )


def beat_duck_settings(mode: str, depth_db: float, key_active_db: float) -> DynamicBandSettings:
    band = PRESENCE_BAND if mode == "presence" else WIDEBAND
    return _duck_settings(band, key_active_db - DUCK_BELOW_ACTIVE_DB, depth_db)


def echo_duck_settings(duck: float, key_active_db: float) -> DynamicBandSettings:
    return _duck_settings(
        WIDEBAND, key_active_db - DUCK_BELOW_ACTIVE_DB, duck / 100.0 * ECHO_DUCK_MAX_DB
    )


@dataclass(frozen=True)
class _SongLevels:
    """Whole-song detector levels of the audible buses, so ranges and full renders agree."""

    vocal_active_db: float | None
    main_active_db: float | None


def _song_levels(
    tracks: list[MixTrack], inputs: MixInputs, gains: dict[str, TrackGain], length: int
) -> _SongLevels:
    buses = _sum_tracks(tracks, inputs, gains, full_window(length))
    return _SongLevels(_active_rms_db(buses.vocal), _active_rms_db(buses.main_key))


def _glue(vocal: Audio, plan: MixPlan, levels: _SongLevels, report: list[StageReport]) -> Audio:
    amount = plan.buses.vocal_glue / 100.0
    if amount <= 0 or levels.vocal_active_db is None:
        report.append(StageReport(stage="vocal_glue", applied=False))
        return vocal
    threshold = float(
        min(levels.vocal_active_db + GLUE_ABOVE_ACTIVE_DB - GLUE_RANGE_DB * amount, 0.0)
    )
    settings = compressor_settings(
        threshold, GLUE_RATIO, GLUE_ATTACK_MS, GLUE_RELEASE_MS, GLUE_MAX_REDUCTION_DB
    )
    glued = linked_compress(vocal, SESSION_RATE_HZ, settings).audio
    average, maximum = measured_reduction(vocal, glued)
    report.append(
        StageReport(
            stage="vocal_glue",
            applied=True,
            gain_db=_round(threshold),
            reduction_avg_db=_round(average),
            reduction_max_db=_round(maximum),
        )
    )
    return glued


def _filter_return(x: Audio, tone_hz: float) -> Audio:
    shaped = highpass(x, RETURN_HIGHPASS_HZ, SESSION_RATE_HZ, RETURN_FILTER_ORDER)
    return lowpass(shaped, tone_hz, SESSION_RATE_HZ, RETURN_FILTER_ORDER)


def _reverb_return(send: Audio, plan: MixPlan) -> Audio:
    reverb = plan.buses.reverb
    plugins: list[Plugin] = []
    if reverb.predelay_ms > 0:
        plugins.append(Delay(reverb.predelay_ms / 1000.0, 0.0, 1.0))
    plugins.append(
        Reverb(
            room_size=reverb.size, damping=reverb.damping, wet_level=1.0, dry_level=0.0, width=1.0
        )
    )
    return _filter_return(run_plugins(send, SESSION_RATE_HZ, plugins), reverb.tone_hz)


def _delay_return(
    send: Audio,
    key: Audio,
    plan: MixPlan,
    levels: _SongLevels,
    report: list[StageReport],
) -> Audio:
    delay = plan.buses.delay
    time_s, _ = delay_time_s(delay)
    echoes = _filter_return(
        run_plugins(send, SESSION_RATE_HZ, [Delay(time_s, delay.feedback, 1.0)]), delay.tone_hz
    )
    if delay.wide:
        shift = ms_to_samples(WIDE_DELAY_MS)
        echoes[1] = np.concatenate([np.zeros(shift), echoes[1, :-shift]])
    if delay.duck <= 0 or levels.vocal_active_db is None:
        report.append(StageReport(stage="delay", applied=True, gain_db=_round(time_s * 1000.0)))
        return echoes
    ducked = dynamic_band(
        echoes, SESSION_RATE_HZ, echo_duck_settings(delay.duck, levels.vocal_active_db), key=key
    )
    report.append(
        StageReport(
            stage="delay",
            applied=True,
            gain_db=_round(time_s * 1000.0),
            reduction_avg_db=_round(ducked.mean_reduction_db),
            reduction_max_db=_round(ducked.max_reduction_db),
        )
    )
    return ducked.audio


def _beat(
    plan: MixPlan,
    source: Audio,
    beat_gain_db: float,
    window: RenderWindow,
    main_key: Audio,
    levels: _SongLevels | None,
    report: list[StageReport],
) -> Audio:
    beat = window.cut(source) * db_to_gain(beat_gain_db)
    duck = plan.beat.duck
    if levels is None or duck.mode == "off" or duck.depth_db <= 0 or levels.main_active_db is None:
        report.append(StageReport(stage="beat_duck", applied=False))
        return beat
    settings = beat_duck_settings(duck.mode, duck.depth_db, levels.main_active_db)
    ducked = dynamic_band(beat, SESSION_RATE_HZ, settings, key=main_key)
    report.append(
        StageReport(
            stage="beat_duck",
            applied=True,
            mode=duck.mode,
            reduction_avg_db=_round(ducked.mean_reduction_db),
            reduction_max_db=_round(ducked.max_reduction_db),
        )
    )
    return ducked.audio


def mix_window(plan: MixPlan, length: int) -> RenderWindow:
    if plan.range is None:
        return full_window(length)
    start, end = ms_to_samples(plan.range.start_ms), ms_to_samples(plan.range.end_ms)
    if end > length:
        raise DspError(
            DspErrorCode.INVALID_RANGE,
            f"The range ends at {plan.range.end_ms} ms but the song is "
            f"{round(length * 1000 / SESSION_RATE_HZ)} ms long. Choose a range inside the song.",
        )
    echo, reverb = _effect_decays(plan)
    return range_window(start, end, length, effect_preroll_s(echo, reverb))


def render_mix(plan: MixPlan, inputs: MixInputs) -> MixResult:
    length = timeline_length(plan, inputs)
    if length > seconds_to_samples(MAX_MIX_S):
        raise DspError(
            DspErrorCode.MIX_TOO_LONG,
            "Mixes are limited to 10 minutes. Trim the beat or the takes.",
        )
    window = mix_window(plan, length)
    beat_gain, gains = gain_staging(plan, inputs, length)
    tracks, beat_on = _audible(plan)
    processed = plan.variant == "processed"
    report: list[StageReport] = []
    buses = _sum_tracks(tracks, inputs, gains, window)
    levels = _song_levels(tracks, inputs, gains, length) if processed else None
    total = np.zeros((2, window.window_length))
    if processed and levels is not None:
        key = buses.vocal.mean(axis=0)
        total += _glue(buses.vocal, plan, levels, report)
        reverb_on, delay_on = _sends_active(plan)
        if reverb_on and np.any(buses.reverb_send):
            total += _reverb_return(buses.reverb_send, plan)
            report.append(StageReport(stage="reverb", applied=True))
        if delay_on and np.any(buses.delay_send):
            total += _delay_return(buses.delay_send, key, plan, levels, report)
    else:
        total += buses.vocal
    if beat_on and inputs.beat is not None and beat_gain is not None:
        total += _beat(plan, inputs.beat, beat_gain, window, buses.main_key, levels, report)
    time_s, synced = delay_time_s(plan.buses.delay)
    return MixResult(
        audio=window.trim(total),
        window=window,
        length=length,
        beat_gain_db=beat_gain,
        track_gains=[gains[track.id] for track in plan.tracks],
        delay_time_s=time_s,
        delay_synced=synced,
        stage_report=report,
    )
