# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#     "pyarrow==22.0.0",
#     "fsspec[http]==2025.10.0",
# ]
# ///
"""Fetches a few LibriSpeech dev-clean utterances (CC BY 4.0) with their Montreal Forced
Aligner word timings, for the real-model alignment tests (`uv run pytest -m models`).
Only one parquet row group (about 15 MB) is read over HTTP; the files are cached outside
git:

    uv run --script scripts/fetch_librispeech.py
"""

import argparse
import json
from pathlib import Path

import fsspec
import pyarrow.parquet as pq

SOURCE = "gilkeyio/librispeech-alignments"
REVISION = "main"
SHARD = "data/dev_clean-00000-of-00001.parquet"
URL = f"https://huggingface.co/datasets/{SOURCE}/resolve/{REVISION}/{SHARD}"
DEFAULT_OUT = Path.home() / ".cache" / "barz-audio" / "librispeech"
UTTERANCES = 5
MIN_WORDS = 12
SECONDS = (6.0, 14.0)
FLAC_MAGIC = b"fLaC"
READ_BLOCK_BYTES = 1 << 20


def _usable(row: dict) -> bool:
    words = [w for w in row["words"] if w["word"]]
    duration = max((w["end"] for w in row["words"]), default=0.0)
    return len(words) >= MIN_WORDS and SECONDS[0] <= duration <= SECONDS[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with fsspec.open(URL, "rb", block_size=READ_BLOCK_BYTES) as handle:
        table = pq.ParquetFile(handle).read_row_group(
            0, columns=["id", "transcript", "audio", "words", "phonemes"]
        )
    rows = sorted((r for r in table.to_pylist() if _usable(r)), key=lambda r: r["id"])
    chosen = rows[:UTTERANCES]
    for row in chosen:
        audio = row["audio"]["bytes"]
        if not audio.startswith(FLAC_MAGIC):
            raise SystemExit(f"{row['id']}: audio is not FLAC")
        (args.out / f"{row['id']}.flac").write_bytes(audio)
        reference = {
            "id": row["id"],
            "transcript": row["transcript"],
            "words": [w for w in row["words"] if w["word"]],
            "phonemes": row["phonemes"],
            "source": f"{SOURCE}@{REVISION} ({SHARD})",
            "licence": "CC BY 4.0 (LibriSpeech, Panayotov et al. 2015; MFA alignments)",
        }
        (args.out / f"{row['id']}.json").write_text(json.dumps(reference, indent=2))
    print(f"wrote {len(chosen)} utterances to {args.out}")


if __name__ == "__main__":
    main()
