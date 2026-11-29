SESSION_RATE_HZ = 48_000
MS_PER_SECOND = 1000.0


def ms_to_samples(ms: float, rate_hz: int = SESSION_RATE_HZ) -> int:
    return round(ms * rate_hz / MS_PER_SECOND)


def samples_to_ms(samples: int, rate_hz: int = SESSION_RATE_HZ) -> float:
    return samples * MS_PER_SECOND / rate_hz


def seconds_to_samples(seconds: float, rate_hz: int = SESSION_RATE_HZ) -> int:
    return round(seconds * rate_hz)
