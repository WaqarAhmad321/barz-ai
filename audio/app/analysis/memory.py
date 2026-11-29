"""Predicted memory growth of each heavy analysis call from the size of its input, for host
memory admission (`app/core/memory.py`). Linear fits to tests/bench/test_memory.py on 48 kHz
input (stereo beats and uploads, mono takes, 3 and 10 minutes, a fresh worker with models
loaded) with at least 6% headroom; the bench fails if a call grows past its prediction.
Align's fixed part is the aligner's arena. Ingest is predicted from the longest decode the
probed stream allows, so it is calibrated at 48 kHz stereo only."""

from dataclasses import dataclass

from app.core.ffmpeg import DECODE_BUDGET_BYTES, FLOAT32_BYTES, AudioStream

BYTES_PER_MIB = 1 << 20
SECONDS_PER_MINUTE = 60.0


@dataclass(frozen=True)
class Growth:
    fixed_mib: float
    per_unit_mib: float

    def mib(self, units: float) -> float:
        return self.fixed_mib + self.per_unit_mib * units


BEAT_PER_MINUTE = Growth(fixed_mib=200.0, per_unit_mib=80.0)
TAKE_SIGNAL_PER_MINUTE = Growth(fixed_mib=120.0, per_unit_mib=71.0)
TAKE_ALIGN_PER_MINUTE = Growth(fixed_mib=920.0, per_unit_mib=14.0)
INGEST_PER_DECODED_MIB = Growth(fixed_mib=60.0, per_unit_mib=2.2)


def minutes(seconds: float) -> float:
    return seconds / SECONDS_PER_MINUTE


def decoded_mib(stream: AudioStream, max_seconds: float) -> float:
    """Upper bound on an upload's decoded float32 size: the longest decode allowed at the
    probed rate and channel count, within the decode budget (container durations are not
    trusted)."""
    frames = max_seconds * stream.sample_rate
    return min(frames * stream.channels * FLOAT32_BYTES, DECODE_BUDGET_BYTES) / BYTES_PER_MIB
