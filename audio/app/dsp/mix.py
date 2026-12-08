"""The multi-track mix over the beat (spec §6.6): placement, gain staging, buses and ducking.

Stems are read from their sources in chunks and summed straight into float32 buses that cover
only the render window, one bus at a time (main key, then the beat, the vocal bus and glue, the
reverb send, the delay send), so a 10-minute mix never holds every stem or every bus at once.
"""

import itertools
import math
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
from numpy.typing import NDArray
from pedalboard import Delay, Pedalboard, Plugin, Reverb

from app.dsp.chain import reduction_between, reduction_power
from app.dsp.dynamic_band import (
    Ballistics,
    DynamicBandSettings,
    compressor_settings,
    dynamic_band,
    linked_compress,
)
from app.dsp.errors import DspError, DspErrorCode
from app.dsp.filters import (
    NYQUIST_FRACTION_LIMIT,
    PEDALBOARD_MIN_SAMPLES,
    WIDEBAND,
    Audio,
    Band,
    SosStream,
    butter_sos,
    db_to_gain,
)
from app.dsp.hashing import Json, settings_hash
from app.dsp.meters import (
    ABSOLUTE_GATE_LUFS,
    LUFS_BLOCK_S,
    LUFS_HOP_S,
    active_level_db,
    array_chunks,
    block_grid,
    chunk_block_power,
    complete_block_count,
    frame_power,
    integrated_lufs,
    loudness_of,
    sample_peak_dbfs,
)
from app.dsp.models import (
    AUTO_GAIN_LIMIT_DB,
    BEAT_SOLO_ID,
    SLAP_NOTE,
    DelayBus,
    MixPlan,
    MixStaging,
    MixTrack,
    StageReport,
    TrackGain,
    TrackStaging,
)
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
LEVEL_BLOCK_S = 0.4
CHUNK_LEVEL_BLOCKS = 16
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
SLAP_MAX_FEEDBACK = 0.2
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

STAGING_TRACK_FIELDS = (
    "id",
    "role",
    "stem_key",
    "offset_ms",
    "nudge_ms",
    "clip",
    "gain_trim_db",
    "auto_level",
    "level_offset_lu",
    "pan",
    "mute",
)
STAGING_BEAT_FIELDS = ("key", "gain_trim_db", "auto_level")

LEVEL_FRAME_SAMPLES = seconds_to_samples(LEVEL_BLOCK_S)
CHUNK_SAMPLES = LEVEL_FRAME_SAMPLES * CHUNK_LEVEL_BLOCKS


class AudioSource(Protocol):
    """A stem or beat at 48 kHz that the mix reads in pieces."""

    @property
    def channels(self) -> int: ...

    @property
    def length(self) -> int: ...

    def read(self, start: int, stop: int) -> Audio:
        """Samples [start, stop) as (channels, stop - start); 0 <= start <= stop <= length."""
        ...

    def release(self) -> None:
        """Drops anything cached; the mix calls it once it no longer needs the source."""
        ...


@dataclass(frozen=True)
class ArrayAudio:
    audio: Audio

    @property
    def channels(self) -> int:
        return int(np.atleast_2d(self.audio).shape[0])

    @property
    def length(self) -> int:
        return int(np.atleast_2d(self.audio).shape[-1])

    def read(self, start: int, stop: int) -> Audio:
        return np.atleast_2d(self.audio)[:, start:stop]

    def release(self) -> None:
        return None


def as_source(audio: Audio | AudioSource) -> AudioSource:
    return ArrayAudio(audio) if isinstance(audio, np.ndarray) else audio


@dataclass(frozen=True)
class MixInputs:
    """Stems by track id, each (channels, samples) at 48 kHz from take time 0; the beat (2, n).
    Arrays or sources that read in pieces."""

    stems: Mapping[str, Audio | AudioSource]
    beat: Audio | AudioSource | None

    def stem(self, track_id: str) -> AudioSource:
        return as_source(self.stems[track_id])

    def beat_source(self) -> AudioSource | None:
        return None if self.beat is None else as_source(self.beat)


@dataclass(frozen=True)
class MixResult:
    audio: Audio
    window: RenderWindow
    length: int
    beat_gain_db: float | None
    track_gains: list[TrackGain]
    delay_time_s: float
    delay_synced: bool
    staging: MixStaging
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
    """The slapback time for a slap, tempo-synced when a BPM and a note are given, else the
    millisecond time."""
    if delay.note == SLAP_NOTE:
        return delay.slap_ms / 1000.0, False
    if delay.bpm is not None and delay.note is not None:
        synced = SECONDS_PER_MINUTE / delay.bpm * NOTE_BEATS[delay.note]
        return min(synced, MAX_DELAY_S), True
    return min(delay.ms / 1000.0, MAX_DELAY_S), False


def delay_feedback(delay: DelayBus) -> float:
    """A slapback is one short echo, so its feedback stays at or under 0.2."""
    if delay.note == SLAP_NOTE:
        return min(delay.feedback, SLAP_MAX_FEEDBACK)
    return delay.feedback


@dataclass(frozen=True)
class Placement:
    """The stem's audible part [first, last) in stem samples, starting at timeline base."""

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

    @property
    def fade(self) -> int:
        return min(ms_to_samples(CLIP_FADE_MS), (self.last - self.first) // 2) if self.fades else 0


def placement(track: MixTrack, stem_length: int) -> Placement:
    first, last = 0, stem_length
    if track.clip is not None:
        first = min(ms_to_samples(track.clip.start_ms), stem_length)
        last = min(ms_to_samples(track.clip.end_ms), stem_length)
    return Placement(
        ms_to_samples(track.offset_ms + track.nudge_ms), first, last, track.clip is not None
    )


def _fade_ramp(position: NDArray[np.int64], fade: int) -> Audio:
    return np.where(position < fade, 0.5 - 0.5 * np.cos(np.pi * position / fade), 1.0)


def placed(source: AudioSource, where: Placement, start: int, stop: int) -> Audio:
    """Timeline samples [start, stop) of the stem's audible part, with 5 ms raised-cosine clip
    fades and silence outside it, in float64."""
    out = np.zeros((source.channels, stop - start))
    lo, hi = max(start, where.start), min(stop, where.end)
    if hi <= lo:
        return out
    local = np.arange(lo - where.base, hi - where.base)
    segment = np.asarray(source.read(int(local[0]), int(local[-1]) + 1), dtype=np.float64)
    if where.fade > 0:
        segment = segment * (
            _fade_ramp(local - where.first, where.fade)
            * _fade_ramp(where.last - 1 - local, where.fade)
        )
    out[:, lo - start : hi - start] = segment
    return out


def pan_gains(pan: float, channels: int) -> tuple[float, float]:
    """Constant power: mono sources sit at -3 dB per side in the centre, stereo at unity."""
    angle = (pan / 100.0 + 1.0) * np.pi / 4.0
    left, right = float(np.cos(angle)), float(np.sin(angle))
    if channels == 1:
        return left, right
    return left * np.sqrt(2.0), right * np.sqrt(2.0)


def to_stereo(audio: Audio, pan: float) -> Audio:
    left, right = pan_gains(pan, audio.shape[0])
    if audio.shape[0] == 1:
        return np.vstack([audio[0] * left, audio[0] * right])
    return np.vstack([audio[0] * left, audio[1] * right])


def _sends_active(plan: MixPlan) -> tuple[bool, bool]:
    reverb = any(not t.mute and t.sends.reverb_db is not None for t in plan.tracks)
    delay = any(not t.mute and t.sends.delay_db is not None for t in plan.tracks)
    return reverb, delay


def _effect_decays(plan: MixPlan) -> tuple[float | None, float | None]:
    reverb_on, delay_on = _sends_active(plan)
    time_s, _ = delay_time_s(plan.buses.delay)
    echo = echo_decay_s(time_s, delay_feedback(plan.buses.delay)) if delay_on else None
    reverb = plan.buses.reverb
    tail = reverb_decay_s(reverb.size, reverb.predelay_ms / 1000.0) if reverb_on else None
    return echo, tail


def _vocal_end(plan: MixPlan, sources: Mapping[str, AudioSource]) -> int:
    ends = (placement(t, sources[t.id].length).end for t in plan.tracks if not t.mute)
    return max(ends, default=0)


def content_length(
    plan: MixPlan, sources: Mapping[str, AudioSource], beat: AudioSource | None
) -> int:
    """Where the beat and the unmuted stems end, before any effect tail: the extent staging
    measures, so reverb and delay settings never change it."""
    return max(0 if beat is None else beat.length, _vocal_end(plan, sources))


def timeline_length(
    plan: MixPlan, sources: Mapping[str, AudioSource], beat: AudioSource | None
) -> int:
    vocal_end = _vocal_end(plan, sources)
    echo, reverb = _effect_decays(plan)
    tails = [s for s in (echo, reverb) if s is not None]
    tail = seconds_to_samples(min(max(tails), MAX_TAIL_S)) if tails and vocal_end > 0 else 0
    return max(content_length(plan, sources, beat), vocal_end + tail)


def _active_blocks(loudness: Audio) -> NDArray[np.bool_]:
    finite = np.isfinite(loudness) & (loudness >= ABSOLUTE_GATE_LUFS)
    if not np.any(finite):
        return finite
    top = float(np.percentile(loudness[finite], ACTIVE_BLOCK_PERCENTILE))
    return finite & (loudness >= top - ACTIVE_BLOCK_RANGE_LU)


def _clamped_auto(value: float) -> float:
    return float(np.clip(value, -AUTO_GAIN_LIMIT_DB, AUTO_GAIN_LIMIT_DB))


def _beat_staging(
    plan: MixPlan, beat: AudioSource | None, length: int
) -> tuple[float | None, Audio | None]:
    """The beat's gain (trim plus auto level to -20 LUFS) and its 400 ms block loudness at that
    gain on the timeline's 100 ms grid."""
    if beat is None:
        return None, None
    audio = beat.read(0, min(beat.length, length))
    gain = plan.beat.gain_trim_db
    if plan.beat.auto_level:
        loudness = integrated_lufs(audio, SESSION_RATE_HZ)
        if loudness is not None:
            gain += _clamped_auto(BEAT_TARGET_LUFS - loudness)
    gain = round(gain, 3)
    block, hop, _ = block_grid(SESSION_RATE_HZ, LUFS_BLOCK_S, LUFS_HOP_S)
    linear = db_to_gain(gain)
    ringing = np.zeros((audio.shape[0], min(block, length - audio.shape[-1])))
    chunks = itertools.chain((chunk * linear for chunk in array_chunks(audio)), [ringing])
    count = complete_block_count(length, block, hop)
    power = chunk_block_power(chunks, SESSION_RATE_HZ, LUFS_BLOCK_S, LUFS_HOP_S, count)
    return gain, loudness_of(power)


def _placed_chunks(source: AudioSource, where: Placement, start: int, stop: int) -> Iterator[Audio]:
    for chunk_start in range(start, stop, CHUNK_SAMPLES):
        yield placed(source, where, chunk_start, min(chunk_start + CHUNK_SAMPLES, stop))


def track_staging(
    track: MixTrack, source: AudioSource, length: int, beat_blocks: Audio | None
) -> TrackStaging:
    """Auto gain from the 400 ms blocks that hold the placed stem, measured over the stem's own
    extent on the timeline's 100 ms grid (the rest of the timeline is silence for it)."""
    where = placement(track, source.length)
    block, hop, _ = block_grid(SESSION_RATE_HZ, LUFS_BLOCK_S, LUFS_HOP_S)
    first = max(0, (where.start - block) // hop + 1)
    last = min(complete_block_count(length, block, hop), -(-where.end // hop))
    silent = TrackStaging(track_id=track.id, auto_gain_db=None, over_beat_unity_lu=None)
    if last <= first:
        return silent
    chunks = _placed_chunks(source, where, first * hop, (last - 1) * hop + block)
    stem = loudness_of(
        chunk_block_power(chunks, SESSION_RATE_HZ, LUFS_BLOCK_S, LUFS_HOP_S, last - first)
    )
    active = _active_blocks(stem)
    if not np.any(active):
        return silent
    both = active
    beat = None
    if beat_blocks is not None:
        beat = np.full(last - first, -np.inf)
        overlap = beat_blocks[first:last]
        beat[: overlap.size] = overlap
        both = active & np.isfinite(beat) & (beat >= ABSOLUTE_GATE_LUFS)
    if beat is not None and np.any(both):
        difference = float(np.median(beat[both] - stem[both]))
        over = float(np.median(stem[both] - beat[both]))
    else:
        difference, over = float(np.median(BEAT_TARGET_LUFS - stem[active])), None
    return TrackStaging(
        track_id=track.id,
        auto_gain_db=_clamped_auto(difference + track.level_offset_lu),
        over_beat_unity_lu=over,
    )


def track_gain(track: MixTrack, staged: TrackStaging) -> TrackGain:
    """Effective gain = auto + trim (trim alone with auto-level off); the same rule for a full
    render and for a range that reuses stored staging."""
    if staged.auto_gain_db is None:
        return TrackGain(
            track_id=track.id,
            auto_gain_db=None,
            effective_gain_db=round(track.gain_trim_db, 3),
            over_beat_lu=None,
            silent=True,
        )
    auto = staged.auto_gain_db
    effective = auto + track.gain_trim_db if track.auto_level else track.gain_trim_db
    over = None if staged.over_beat_unity_lu is None else staged.over_beat_unity_lu + effective
    return TrackGain(
        track_id=track.id,
        auto_gain_db=round(auto, 3),
        effective_gain_db=round(effective, 3),
        over_beat_lu=None if over is None else round(over, 3),
        silent=False,
    )


def _audible(plan: MixPlan) -> tuple[list[MixTrack], bool]:
    solo = set(plan.solo)
    tracks = [t for t in plan.tracks if not t.mute and (not solo or t.id in solo)]
    beat = plan.beat.key is not None and not plan.beat.mute and (not solo or BEAT_SOLO_ID in solo)
    return tracks, beat


@dataclass(frozen=True)
class _Feed:
    """One audible track as it enters the buses."""

    track: MixTrack
    source: AudioSource
    where: Placement
    gain: float

    def stereo(self, start: int, stop: int) -> Audio:
        return to_stereo(placed(self.source, self.where, start, stop) * self.gain, self.track.pan)


Send = Callable[[MixTrack], float | None]


def _vocal_send(track: MixTrack) -> float | None:
    return 1.0


def _reverb_send(track: MixTrack) -> float | None:
    return None if track.sends.reverb_db is None else db_to_gain(track.sends.reverb_db)


def _delay_send(track: MixTrack) -> float | None:
    return None if track.sends.delay_db is None else db_to_gain(track.sends.delay_db)


def _sum_bus(feeds: list[_Feed], start: int, stop: int, send: Send) -> Audio:
    """The post-fader stereo sum of the feeds over timeline [start, stop), float32."""
    bus = np.zeros((2, stop - start), dtype=np.float32)
    for feed in feeds:
        level = send(feed.track)
        lo, hi = max(start, feed.where.start), min(stop, feed.where.end)
        if level is None or hi <= lo:
            continue
        for chunk_start in range(lo, hi, CHUNK_SAMPLES):
            chunk_stop = min(chunk_start + CHUNK_SAMPLES, hi)
            bus[:, chunk_start - start : chunk_stop - start] += (
                feed.stereo(chunk_start, chunk_stop) * level
            )
    return bus


def _sum_main_key(feeds: list[_Feed], start: int, stop: int) -> Audio:
    """The main-role tracks' mono sum over timeline [start, stop): the ducking key, float32."""
    key = np.zeros(stop - start, dtype=np.float32)
    for feed in feeds:
        lo, hi = max(start, feed.where.start), min(stop, feed.where.end)
        if feed.track.role != "main" or hi <= lo:
            continue
        for chunk_start in range(lo, hi, CHUNK_SAMPLES):
            chunk_stop = min(chunk_start + CHUNK_SAMPLES, hi)
            key[chunk_start - start : chunk_stop - start] += feed.stereo(
                chunk_start, chunk_stop
            ).mean(axis=0)
    return key


def _active_rms_db(x: Audio) -> float | None:
    return active_level_db(frame_power(x, LEVEL_FRAME_SAMPLES))


def _streamed_levels(feeds: list[_Feed], length: int) -> tuple[float | None, float | None]:
    """Whole-song vocal and main bus levels, summed chunk by chunk over the full timeline: the
    same values a full render reads off its buses."""
    vocal: list[Audio] = []
    main: list[Audio] = []
    for start in range(0, length, CHUNK_SAMPLES):
        stop = min(start + CHUNK_SAMPLES, length)
        vocal.append(frame_power(_sum_bus(feeds, start, stop, _vocal_send), LEVEL_FRAME_SAMPLES))
        main.append(frame_power(_sum_main_key(feeds, start, stop), LEVEL_FRAME_SAMPLES))
    if not vocal:
        return None, None
    return active_level_db(np.concatenate(vocal)), active_level_db(np.concatenate(main))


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


def reverb_duck_settings(duck_db: float, key_active_db: float) -> DynamicBandSettings:
    return _duck_settings(WIDEBAND, key_active_db - DUCK_BELOW_ACTIVE_DB, duck_db)


def _glue(
    vocal: Audio, plan: MixPlan, vocal_active_db: float | None, report: list[StageReport]
) -> Audio:
    amount = plan.buses.vocal_glue / 100.0
    if amount <= 0 or vocal_active_db is None:
        report.append(StageReport(stage="vocal_glue", applied=False))
        return vocal
    threshold = float(min(vocal_active_db + GLUE_ABOVE_ACTIVE_DB - GLUE_RANGE_DB * amount, 0.0))
    settings = compressor_settings(
        threshold, GLUE_RATIO, GLUE_ATTACK_MS, GLUE_RELEASE_MS, GLUE_MAX_REDUCTION_DB
    )
    before = reduction_power(vocal)
    linked_compress(vocal, SESSION_RATE_HZ, settings, out=vocal)
    average, maximum = reduction_between(before, reduction_power(vocal))
    report.append(
        StageReport(
            stage="vocal_glue",
            applied=True,
            gain_db=_round(threshold),
            reduction_avg_db=_round(average),
            reduction_max_db=_round(maximum),
        )
    )
    return vocal


def _return_sos(tone_hz: float) -> Audio:
    """High-pass at 300 Hz then low-pass at tone_hz, as one cascade."""
    sections = [butter_sos(RETURN_FILTER_ORDER, RETURN_HIGHPASS_HZ, SESSION_RATE_HZ, "highpass")]
    if tone_hz < NYQUIST_FRACTION_LIMIT * SESSION_RATE_HZ:
        sections.append(butter_sos(RETURN_FILTER_ORDER, tone_hz, SESSION_RATE_HZ, "lowpass"))
    return np.vstack(sections)


def _chunk_bounds(start: int, stop: int) -> list[tuple[int, int]]:
    """CHUNK_SAMPLES pieces of [start, stop); a short tail joins the piece before it, so
    pedalboard never sees a buffer it could read transposed."""
    edges = list(range(start, stop, CHUNK_SAMPLES))
    if len(edges) > 1 and stop - edges[-1] < PEDALBOARD_MIN_SAMPLES:
        edges.pop()
    return list(zip(edges, [*edges[1:], stop], strict=True))


Sink = Callable[[int, int, Audio], None]


def _stream_return(
    feeds: list[_Feed],
    window: RenderWindow,
    send: Send,
    plugins: list[Plugin],
    tone_hz: float,
    sink: Sink,
) -> bool:
    """Builds a send chunk by chunk, runs it through the plugins (pedalboard state carried with
    reset=False, which matches one whole-buffer call exactly) and the return filter, and hands
    each chunk to sink at its window offset. Returns whether the send held any signal."""
    board = Pedalboard(plugins)
    board.reset()
    tone = SosStream(_return_sos(tone_hz), 2)
    heard = False
    for start, stop in _chunk_bounds(window.window_start, window.window_end):
        chunk = _sum_bus(feeds, start, stop, send)
        heard = heard or bool(np.any(chunk))
        wet = board.process(chunk, SESSION_RATE_HZ, reset=False)
        sink(start - window.window_start, stop - window.window_start, tone(wet))
    return heard


def _add_reverb_return(
    total: Audio,
    feeds: list[_Feed],
    window: RenderWindow,
    key: Audio | None,
    plan: MixPlan,
    vocal_active_db: float | None,
) -> StageReport | None:
    """Adds the reverb return to total, ducked by the vocal bus when duck_db is set; None when
    nothing was sent."""
    reverb = plan.buses.reverb
    plugins: list[Plugin] = []
    if reverb.predelay_ms > 0:
        plugins.append(Delay(reverb.predelay_ms / 1000.0, 0.0, 1.0))
    plugins.append(
        Reverb(
            room_size=reverb.size, damping=reverb.damping, wet_level=1.0, dry_level=0.0, width=1.0
        )
    )
    if key is None or vocal_active_db is None or reverb.duck_db <= 0:

        def add(first: int, last: int, chunk: Audio) -> None:
            total[:, first:last] += chunk

        heard = _stream_return(feeds, window, _reverb_send, plugins, reverb.tone_hz, add)
        return StageReport(stage="reverb", applied=True) if heard else None
    wet = np.zeros((2, window.window_length), dtype=np.float32)

    def store(first: int, last: int, chunk: Audio) -> None:
        wet[:, first:last] = chunk

    if not _stream_return(feeds, window, _reverb_send, plugins, reverb.tone_hz, store):
        return None
    settings = reverb_duck_settings(reverb.duck_db, vocal_active_db)
    ducked = dynamic_band(wet, SESSION_RATE_HZ, settings, key=key, out=wet)
    total += wet
    return StageReport(
        stage="reverb",
        applied=True,
        reduction_avg_db=_round(ducked.mean_reduction_db),
        reduction_max_db=_round(ducked.max_reduction_db),
    )


def _delay_return(
    feeds: list[_Feed],
    window: RenderWindow,
    key: Audio | None,
    plan: MixPlan,
    vocal_active_db: float | None,
) -> tuple[Audio, StageReport] | None:
    delay = plan.buses.delay
    time_s, _ = delay_time_s(delay)
    echoes = np.zeros((2, window.window_length), dtype=np.float32)

    def store(first: int, last: int, chunk: Audio) -> None:
        echoes[:, first:last] = chunk

    plugins: list[Plugin] = [Delay(time_s, delay_feedback(delay), 1.0)]
    if not _stream_return(feeds, window, _delay_send, plugins, delay.tone_hz, store):
        return None
    if delay.wide:
        shift = ms_to_samples(WIDE_DELAY_MS)
        echoes[1, shift:] = echoes[1, :-shift]
        echoes[1, :shift] = 0.0
    entry = StageReport(stage="delay", applied=True, gain_db=_round(time_s * 1000.0))
    if key is None or vocal_active_db is None:
        return echoes, entry
    settings = echo_duck_settings(delay.duck, vocal_active_db)
    ducked = dynamic_band(echoes, SESSION_RATE_HZ, settings, key=key, out=echoes)
    return echoes, entry.model_copy(
        update={
            "reduction_avg_db": _round(ducked.mean_reduction_db),
            "reduction_max_db": _round(ducked.max_reduction_db),
        }
    )


def _beat(
    plan: MixPlan,
    source: AudioSource,
    beat_gain_db: float,
    window: RenderWindow,
    main_key: Audio | None,
    main_active_db: float | None,
) -> tuple[Audio, StageReport]:
    beat = np.zeros((2, window.window_length), dtype=np.float32)
    available = max(0, min(window.window_end, source.length) - window.window_start)
    beat[:, :available] = source.read(window.window_start, window.window_start + available)
    source.release()
    beat *= db_to_gain(beat_gain_db)
    duck = plan.beat.duck
    if main_key is None or duck.mode == "off" or duck.depth_db <= 0 or main_active_db is None:
        return beat, StageReport(stage="beat_duck", applied=False)
    settings = beat_duck_settings(duck.mode, duck.depth_db, main_active_db)
    ducked = dynamic_band(beat, SESSION_RATE_HZ, settings, key=main_key)
    return ducked.audio, StageReport(
        stage="beat_duck",
        applied=True,
        mode=duck.mode,
        reduction_avg_db=_round(ducked.mean_reduction_db),
        reduction_max_db=_round(ducked.max_reduction_db),
    )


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


def staging_basis(plan: MixPlan) -> str:
    """Hash of every plan input whole-song staging depends on: the beat file and its gain
    settings, each track's stem, placement, levels, pan and mute, and the solo set. Bus and send
    settings stay out: staging measures the dry stems and beat over their own extent."""
    beat = plan.beat
    inputs: Json = {
        "beat": None
        if beat.key is None
        else beat.model_dump(mode="json", include=set(STAGING_BEAT_FIELDS)),
        "solo": sorted(plan.solo),
        "tracks": [
            track.model_dump(mode="json", include=set(STAGING_TRACK_FIELDS))
            for track in plan.tracks
        ],
    }
    return settings_hash(inputs)


def _stored_staging(plan: MixPlan, basis: str) -> MixStaging | None:
    if plan.staging is None:
        return None
    if plan.staging.basis != basis:
        raise DspError(
            DspErrorCode.STAGING_STALE,
            "The stored staging was measured with other stems, placement, levels, solo or beat "
            "settings. Render this range without staging, or render the full mix again and "
            "store its staging.",
        )
    return plan.staging


def _staging(
    plan: MixPlan,
    sources: Mapping[str, AudioSource],
    beat: AudioSource | None,
    length: int,
    basis: str,
) -> MixStaging:
    """The stored staging when its basis matches, else gains from the full-length inputs (bus
    levels are filled in later)."""
    stored = _stored_staging(plan, basis)
    if stored is not None:
        return stored
    beat_gain, beat_blocks = _beat_staging(plan, beat, length)
    return MixStaging(
        basis=basis,
        beat_gain_db=beat_gain,
        vocal_active_db=None,
        main_active_db=None,
        tracks=[
            track_staging(track, sources[track.id], length, beat_blocks) for track in plan.tracks
        ],
    )


@dataclass
class _Levels:
    vocal_active_db: float | None
    main_active_db: float | None


def render_mix(plan: MixPlan, inputs: MixInputs) -> MixResult:
    sources = {track.id: inputs.stem(track.id) for track in plan.tracks}
    beat = inputs.beat_source() if plan.beat.key is not None else None
    length = timeline_length(plan, sources, beat)
    if length > seconds_to_samples(MAX_MIX_S):
        raise DspError(
            DspErrorCode.MIX_TOO_LONG,
            "Mixes are limited to 10 minutes. Trim the beat or the takes.",
        )
    window = mix_window(plan, length)
    content = content_length(plan, sources, beat)
    staging = _staging(plan, sources, beat, content, staging_basis(plan))
    staged = {entry.track_id: entry for entry in staging.tracks}
    gains = {track.id: track_gain(track, staged[track.id]) for track in plan.tracks}
    tracks, beat_on = _audible(plan)
    feeds = [
        _Feed(
            track,
            sources[track.id],
            placement(track, sources[track.id].length),
            db_to_gain(gains[track.id].effective_gain_db),
        )
        for track in tracks
    ]
    processed = plan.variant == "processed"
    measure_buses = window.is_full
    levels = _Levels(staging.vocal_active_db, staging.main_active_db)
    if plan.staging is None and not window.is_full:
        levels = _Levels(*_streamed_levels(feeds, content))
    start, stop = window.window_start, window.window_end
    total = np.zeros((2, window.window_length), dtype=np.float32)
    report: list[StageReport] = []

    main_key = _sum_main_key(feeds, start, stop) if processed or measure_buses else None
    if measure_buses and main_key is not None:
        levels.main_active_db = _active_rms_db(main_key)
    beat_entry = None
    if beat_on and beat is not None and staging.beat_gain_db is not None:
        beat_audio, beat_entry = _beat(
            plan,
            beat,
            staging.beat_gain_db,
            window,
            main_key if processed else None,
            levels.main_active_db,
        )
        total += beat_audio
        del beat_audio
    if beat is not None:
        beat.release()
    del main_key

    vocal = _sum_bus(feeds, start, stop, _vocal_send)
    if measure_buses:
        levels.vocal_active_db = _active_rms_db(vocal)
    if not processed:
        total += vocal
    else:
        reverb_on, delay_on = _sends_active(plan)
        delay_ducked = delay_on and plan.buses.delay.duck > 0
        reverb_ducked = reverb_on and plan.buses.reverb.duck_db > 0
        vocal_key = vocal.mean(axis=0) if delay_ducked or reverb_ducked else None
        total += _glue(vocal, plan, levels.vocal_active_db, report)
        del vocal
        delay_entry = None
        if delay_on:
            delay_key = vocal_key if delay_ducked else None
            delayed = _delay_return(feeds, window, delay_key, plan, levels.vocal_active_db)
            if delayed is not None:
                total += delayed[0]
                delay_entry = delayed[1]
            del delayed
        if reverb_on:
            reverb_entry = _add_reverb_return(
                total, feeds, window, vocal_key, plan, levels.vocal_active_db
            )
            if reverb_entry is not None:
                report.append(reverb_entry)
        del vocal_key
        if delay_entry is not None:
            report.append(delay_entry)
    if beat_entry is not None:
        report.append(beat_entry)
    time_s, synced = delay_time_s(plan.buses.delay)
    return MixResult(
        audio=window.trim(total),
        window=window,
        length=length,
        beat_gain_db=staging.beat_gain_db,
        track_gains=[gains[track.id] for track in plan.tracks],
        delay_time_s=time_s,
        delay_synced=synced,
        staging=staging.model_copy(
            update={
                "vocal_active_db": levels.vocal_active_db,
                "main_active_db": levels.main_active_db,
            }
        ),
        stage_report=report,
    )
