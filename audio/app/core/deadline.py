import time
from dataclasses import dataclass

from app.core.errors import ErrorCode, ServiceError

DEADLINE_HEADER = "X-Deadline-Ms"
MS_PER_SECOND = 1000


def now_epoch_ms() -> float:
    return time.time() * MS_PER_SECOND


@dataclass(frozen=True)
class Deadline:
    epoch_ms: int | None

    @classmethod
    def from_header(cls, value: str | None) -> "Deadline":
        if value is None:
            return cls(None)
        if not value.isdigit() or len(value) > 16:
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                f"{DEADLINE_HEADER} must be an absolute epoch time in milliseconds.",
            )
        return cls(int(value))

    def remaining_s(self) -> float | None:
        if self.epoch_ms is None:
            return None
        return (self.epoch_ms - now_epoch_ms()) / MS_PER_SECOND

    def check(self, step: str) -> None:
        remaining = self.remaining_s()
        if remaining is not None and remaining <= 0:
            raise ServiceError(
                ErrorCode.DEADLINE_EXCEEDED,
                f"The caller's deadline passed before step '{step}'; the work was stopped.",
            )

    def timeout_s(self, cap_s: float) -> float:
        remaining = self.remaining_s()
        if remaining is None:
            return cap_s
        return max(0.001, min(cap_s, remaining))
