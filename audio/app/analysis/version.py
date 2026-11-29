import hashlib
import json

ANALYZER_VERSION = "1.0.0"


def params_hash(stage: str, params: dict[str, object]) -> str:
    """SHA-256 of the analyser version, the stage and its parameters, for staleness checks."""
    payload = {"analyzer_version": ANALYZER_VERSION, "stage": stage, "params": params}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
