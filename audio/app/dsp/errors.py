from enum import StrEnum


class DspErrorCode(StrEnum):
    INVALID_RANGE = "invalid_range"
    MIX_TOO_LONG = "mix_too_long"
    SILENT_INPUT = "silent_input"
    PLAN_HASH_MISMATCH = "plan_hash_mismatch"
    STAGING_STALE = "staging_stale"


STATUS_BY_DSP_CODE: dict[DspErrorCode, int] = {
    DspErrorCode.INVALID_RANGE: 422,
    DspErrorCode.MIX_TOO_LONG: 422,
    DspErrorCode.SILENT_INPUT: 422,
    DspErrorCode.PLAN_HASH_MISMATCH: 422,
    DspErrorCode.STAGING_STALE: 422,
}


class DspError(Exception):
    """A render its inputs rule out; the detail tells the caller what to change."""

    def __init__(self, code: DspErrorCode, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.status = STATUS_BY_DSP_CODE[code]
        self.detail = detail
