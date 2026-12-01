"""Canonical plan JSON and its sha256 (spec §6.8): sorted keys, dB to 0.01, Hz and times to 0.1,
other numbers to 4 decimals, integral numbers written as integers.

Rounding is decimal half-up on each float's shortest decimal form (ties away from zero), so
2.675 dB is 2.68 and 0.125 dB is 0.13 whatever the binary float underneath. This is the only
implementation: the server asks `/v1/dsp/plan` for hashes and never computes one itself.
tests/golden/dsp_settings_hash.json pins a plan, its hash and the half-way cases.
"""

import hashlib
import json
from decimal import ROUND_HALF_UP, Context, Decimal, localcontext

LEVEL_SUFFIXES = ("_db", "_lu", "_lufs", "_dbtp", "_dbfs")
FINE_SUFFIXES = ("_hz", "_ms")
LEVEL_DECIMALS = 2
FINE_DECIMALS = 1
OTHER_DECIMALS = 4
DECIMAL_PRECISION = 400

Json = None | bool | int | float | str | list["Json"] | dict[str, "Json"]


def _decimals(key: str | None) -> int:
    if key is not None and key.endswith(LEVEL_SUFFIXES):
        return LEVEL_DECIMALS
    if key is not None and key.endswith(FINE_SUFFIXES):
        return FINE_DECIMALS
    return OTHER_DECIMALS


def round_half_up(value: float, decimals: int) -> int | float:
    """value's shortest decimal form rounded to `decimals` places, ties away from zero; an
    integral result (including -0) comes back as an int."""
    with localcontext(Context(prec=DECIMAL_PRECISION)):
        rounded = Decimal(repr(float(value))).quantize(
            Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP
        )
    if rounded == rounded.to_integral_value():
        return int(rounded)
    return float(rounded)


def canonical(value: Json, key: str | None = None) -> Json:
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, int | float):
        return round_half_up(value, _decimals(key))
    if isinstance(value, list):
        return [canonical(item, key) for item in value]
    return {name: canonical(item, name) for name, item in sorted(value.items())}


def canonical_json(value: Json) -> str:
    return json.dumps(canonical(value), sort_keys=True, separators=(",", ":"), allow_nan=False)


def settings_hash(value: Json) -> str:
    return hashlib.sha256(canonical_json(value).encode()).hexdigest()
