"""Real-take evaluation (spec 9). Runs the service in-process with the real models and prints
per-metric numbers against the targets.

    uv run python -m eval.delivery --data /path/to/eval-data      # owner's labelled set
    uv run python -m eval.delivery --smoke                        # generated audio

Data layout (kept outside git):
    takes/<name>/take.wav       dry vocal take
    takes/<name>/beat.wav       the beat it was recorded on (optional)
    takes/<name>/take.json      {"offset_ms": 0, "role": "main", "bars": [AlignBar, ...],
                                 "beat_bpm": 90.0}
    takes/<name>/labels.txt     Audacity labels: "w:<bar>:<word>" at each word onset, "breath"
                                spans
    beats/<name>.wav + beats/labels.json   {"<name>": {"bpm": 140, "pitch_class": 9,
                                            "mode": "minor"}}
"""

import argparse
import json
import secrets
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from app.analysis.runtime import load_analysis_models
from app.core.settings import Settings
from app.main import create_app
from eval.metrics import (
    bpm_accuracy,
    event_f1,
    key_match,
    onset_errors,
    onset_summary,
    read_labels,
)

MODEL_DIR = Path(__file__).parents[1] / "models"
FALLBACK_MATCH_S = 0.1
TARGETS = {
    "onset_median_ms": 20.0,
    "onset_within_50ms_pct": 90.0,
    "right_bar_pct": 95.0,
    "breath_f1": 0.8,
    "bpm_acc1_pct": 85.0,
    "bpm_acc2_pct": 100.0,
    "key_exact_or_relative_pct": 85.0,
}


def _key(kind: str, ext: str) -> str:
    h32 = secrets.token_hex(16)
    return f"{kind}/{h32[:2]}/{h32}.{ext}"


class Service:
    def __init__(self, storage: Path) -> None:
        token = secrets.token_hex(32)
        settings = Settings(
            audio_service_token=token, storage_dir=storage, model_dir=MODEL_DIR, log_level="warning"
        )
        self.storage = storage
        self.client = TestClient(create_app(settings, load_models=load_analysis_models))
        self.client.__enter__()
        self.headers = {"X-Audio-Token": token, "X-Request-Id": "eval"}

    def call(self, path: str, body: dict) -> dict:
        response = self.client.post(path, json=body, headers=self.headers)
        if response.status_code != 200:
            raise RuntimeError(f"{path} answered {response.status_code}: {response.json()}")
        return response.json()

    def ingest(self, source: Path, subject: str) -> dict:
        key = _key(subject, source.suffix.lstrip("."))
        (self.storage / key).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, self.storage / key)
        outputs = {
            r: _key(subject, e)
            for r, e in (
                ("processing", "flac"),
                ("sync", "flac"),
                ("stream", "m4a"),
                ("peaks", "json"),
            )
        }
        return self.call(
            "/v1/ingest/audio", {"subject": subject, "input_key": key, "outputs": outputs}
        )

    def beat(self, source: Path) -> dict:
        processing = self.ingest(source, "beat")["processing"]["key"]
        result = self.call(
            "/v1/analyze/beat",
            {
                "analysis_id": "eval",
                "input_key": processing,
                "outputs": {"data": _key("analysis", "json")},
            },
        )
        return {**result, "processing_key": processing}


def evaluate_beats(service: Service, folder: Path) -> dict[str, float | None]:
    labels_path = folder / "labels.json"
    if not labels_path.is_file():
        return {}
    labels = json.loads(labels_path.read_text())
    acc1, acc2, keys = [], [], []
    for name, truth in labels.items():
        result = service.beat(folder / f"{name}.wav")
        one, two = bpm_accuracy(result["tempo"]["bpm"], truth["bpm"])
        acc1.append(one)
        acc2.append(two)
        if "pitch_class" in truth:
            predicted = (result["key"]["pitch_class"], result["key"]["mode"])
            keys.append(key_match(predicted, (truth["pitch_class"], truth["mode"])) != "wrong")
    return {
        "beats": len(acc1),
        "bpm_acc1_pct": round(100 * float(np.mean(acc1)), 1) if acc1 else None,
        "bpm_acc2_pct": round(100 * float(np.mean(acc2)), 1) if acc2 else None,
        "key_exact_or_relative_pct": round(100 * float(np.mean(keys)), 1) if keys else None,
    }


def evaluate_take(service: Service, folder: Path) -> dict[str, object]:
    meta = json.loads((folder / "take.json").read_text())
    labels = read_labels(folder / "labels.txt")
    take = service.ingest(folder / "take.wav", "take")["processing"]["key"]
    beat_input = None
    if (folder / "beat.wav").is_file():
        beat_input = {
            "processing_key": service.beat(folder / "beat.wav")["processing_key"],
            "offset_ms": meta.get("offset_ms", 0.0),
        }
    signal = service.call(
        "/v1/analyze/take/signal",
        {
            "analysis_id": "eval",
            "input_key": take,
            "outputs": {"data": _key("analysis", "json")},
            "original_lossless": True,
            **({"beat": beat_input} if beat_input else {}),
        },
    )
    truth_words = {lab.text[2:]: lab.start_s for lab in labels if lab.text.startswith("w:")}
    truth_breaths = [(lab.start_s, lab.end_s) for lab in labels if lab.text == "breath"]
    predicted_breaths = [(b["start_ms"] / 1000, b["end_ms"] / 1000) for b in signal["breaths"]]
    predicted_words: dict[str, float] = {}
    right_bar: list[bool] = []
    method = "onset_fallback"
    if meta.get("bars"):
        align = service.call(
            "/v1/analyze/take/align",
            {"analysis_id": "eval", "input_key": take, "bars": meta["bars"]},
        )
        method = align["method"]
        refs = {bar["ref"]: index for index, bar in enumerate(meta["bars"])}
        onsets = np.array([n["vowel_onset_ms"] for n in signal["nuclei"]]) / 1000
        for bar in align["performed_bars"]:
            for word in bar["words"]:
                if word["start_ms"] is None:
                    continue
                start = word["start_ms"] / 1000
                near = onsets[(onsets >= start - 0.06) & (onsets <= start + 0.12)]
                key = f"{refs[bar['bar_ref']]}:{word['index']}"
                predicted_words.setdefault(key, float(near.min()) if near.size else start)
        for key, truth_time in truth_words.items():
            bar_index = int(key.split(":")[0])
            placed = [
                refs[bar["bar_ref"]]
                for bar in align["performed_bars"]
                if bar["start_ms"] / 1000 - 0.25 <= truth_time <= bar["end_ms"] / 1000 + 0.25
            ]
            right_bar.append(bar_index in placed)
    if not meta.get("bars"):
        onsets = np.array([n["vowel_onset_ms"] for n in signal["nuclei"]]) / 1000
        for key, truth_time in truth_words.items():
            if onsets.size and np.min(np.abs(onsets - truth_time)) <= FALLBACK_MATCH_S:
                predicted_words[key] = float(onsets[np.argmin(np.abs(onsets - truth_time))])
    return {
        "take": folder.name,
        "method": method,
        "onsets": onset_summary(onset_errors(predicted_words, truth_words)),
        "right_bar_pct": round(100 * float(np.mean(right_bar)), 1) if right_bar else None,
        "breath_f1": round(event_f1(predicted_breaths, truth_breaths), 3),
    }


def smoke_data(root: Path) -> Path:
    """Generated beats and a labelled synthetic take, so the harness runs without real data."""
    from tests.fixtures import synth

    beats = root / "beats"
    beats.mkdir(parents=True)
    labels = {}
    for name, bpm in (("click90", 90.0), ("click140", 140.0)):
        audio, _ = synth.click_track(bpm, 20.0)
        synth.write_wav(beats / f"{name}.wav", np.stack([audio, audio], axis=1))
        labels[name] = {"bpm": bpm}
    trap, _ = synth.drum_pattern(140, 12, kicks=(0,), snares=(2,), hats_per_beat=4)
    harmony = synth.chord_progression(9, "minor", measures=12, bpm=140)[: trap.size]
    synth.write_wav(beats / "trap140.wav", np.stack([trap[: harmony.size] + harmony] * 2, axis=1))
    labels["trap140"] = {"bpm": 140.0, "pitch_class": 9, "mode": "minor"}
    (beats / "labels.json").write_text(json.dumps(labels))
    take_dir = root / "takes" / "synthetic"
    take_dir.mkdir(parents=True)
    onsets = [1.0 + 0.3 * i for i in range(16)]
    breaths = (6.2, 9.4)
    synth.write_wav(
        take_dir / "take.wav", synth.synthetic_take(onsets, seconds=12.0, breaths_s=breaths)
    )
    lines = [f"{t:.6f}\t{t:.6f}\tw:0:{i}" for i, t in enumerate(onsets)]
    lines += [f"{b:.6f}\t{b + 0.35:.6f}\tbreath" for b in breaths]
    (take_dir / "labels.txt").write_text("\n".join(lines) + "\n")
    (take_dir / "take.json").write_text(json.dumps({"offset_ms": 0, "role": "main", "bars": []}))
    return root


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--data", type=Path, help="folder with takes/ and beats/")
    source.add_argument("--smoke", action="store_true", help="run on generated audio")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as scratch:
        storage = Path(scratch) / "storage"
        storage.mkdir()
        data = smoke_data(Path(scratch) / "data") if args.smoke else args.data
        service = Service(storage)
        report: dict[str, object] = {"beats": evaluate_beats(service, data / "beats")}
        takes = sorted(p for p in (data / "takes").glob("*") if p.is_dir())
        report["takes"] = [evaluate_take(service, folder) for folder in takes]
        report["targets"] = TARGETS
    json.dump(report, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
