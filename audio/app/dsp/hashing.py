"""Canonical plan JSON and its sha256 (spec §6.8): sorted keys, dB to 0.01, Hz and times to 0.1,
other numbers to 4 decimals, integral numbers written as integers (as JSON.stringify does).

The server's settings-hash.ts applies the same rules; tests/dsp/golden/settings_hash.json holds
a plan and its hash so the two implementations can be checked against each other.
"""

import hashlib
import json

LEVEL_SUFFIXES = ("_db", "_lu", "_lufs", "_dbtp", "_dbfs")
FINE_SUFFIXES = ("_hz", "_ms")
LEVEL_DECIMALS = 2
FINE_DECIMALS = 1
OTHER_DECIMALS = 4

Json = None | bool | int | float | str | list["Json"] | dict[str, "Json"]


def _decimals(key: str | None) -> int:
    if key is not None and key.endswith(LEVEL_SUFFIXES):
        return LEVEL_DECIMALS
    if key is not None and key.endswith(FINE_SUFFIXES):
        return FINE_DECIMALS
    return OTHER_DECIMALS


def canonical(value: Json, key: str | None = None) -> Json:
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, int | float):
        rounded = round(float(value), _decimals(key))
        return int(rounded) if rounded.is_integer() else rounded
    if isinstance(value, list):
        return [canonical(item, key) for item in value]
    return {name: canonical(item, name) for name, item in sorted(value.items())}


def canonical_json(value: Json) -> str:
    return json.dumps(canonical(value), sort_keys=True, separators=(",", ":"), allow_nan=False)


def settings_hash(value: Json) -> str:
    return hashlib.sha256(canonical_json(value).encode()).hexdigest()
