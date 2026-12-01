# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#     "torch==2.14.1",
#     "transformers==5.24.1",
#     "onnx==1.23.2",
#     "onnxruntime==1.32.0",
#     "numpy>=2.5.5",
# ]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
# ///
"""Fetches the pinned model files, exports the aligner to ONNX, quantises it and writes
MODEL_DIR/manifest.json with every file's SHA-256.

Runs at image build (and once on a developer machine) with torch; the runtime image never
installs torch:

    uv run --script scripts/fetch_models.py --out models
"""

import argparse
import hashlib
import json
import shutil
import sys
import urllib.request
from pathlib import Path

ALIGNER_REPO = "facebook/wav2vec2-xlsr-53-espeak-cv-ft"
ALIGNER_REVISION = "2c733782da5604684829819a5eb744c193fe9398"
ALIGNER_LICENCE = "Apache-2.0"
ALIGNER_FILES = {
    "config.json": "4609fb49b7e1d28aecb2840da1926c40bd915bc6f1120a940afacf7159bbfb13",
    "preprocessor_config.json": "a2254a5b58f72cd4de3632f8eee64f3f098b7c1402128d2f419e7d00ae13e335",
    "vocab.json": "d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0",
    "pytorch_model.bin": "04366b6c8d24099ef313cf02f0e58d26f5dddfda16edbfc8eb2c713d94a9f551",
}
VAD_SOURCE = "snakers4/silero-vad"
VAD_REVISION = "v6.3"
VAD_LICENCE = "MIT"
VAD_URL = f"https://raw.githubusercontent.com/{VAD_SOURCE}/{VAD_REVISION}/src/silero_vad/data/silero_vad.onnx"
VAD_SHA256 = "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31"
ONNX_OPSET = 17
DOWNLOAD_CHUNK_BYTES = 1 << 20
EXPORT_SECONDS = 2
SAMPLE_RATE = 16_000


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(DOWNLOAD_CHUNK_BYTES):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, target: Path, expected_sha256: str) -> None:
    if target.is_file() and expected_sha256 and sha256(target) == expected_sha256:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(url, timeout=60) as response, partial.open("wb") as out:  # noqa: S310
        shutil.copyfileobj(response, out, DOWNLOAD_CHUNK_BYTES)
    actual = sha256(partial)
    if expected_sha256 and actual != expected_sha256:
        partial.unlink()
        sys.exit(f"{url}: SHA-256 {actual} does not match the pinned {expected_sha256}")
    if not expected_sha256:
        print(f"unpinned {target.name}: sha256 {actual}", file=sys.stderr)
    partial.replace(target)


def fetch_aligner(source_dir: Path) -> None:
    for name, expected in ALIGNER_FILES.items():
        url = f"https://huggingface.co/{ALIGNER_REPO}/resolve/{ALIGNER_REVISION}/{name}"
        download(url, source_dir / name, expected)


def export_aligner(source_dir: Path, fp32_path: Path) -> None:
    import torch
    from transformers import Wav2Vec2ForCTC

    model = Wav2Vec2ForCTC.from_pretrained(source_dir, local_files_only=True)
    model.eval()
    example = torch.zeros(1, SAMPLE_RATE * EXPORT_SECONDS)
    with torch.inference_mode():
        torch.onnx.export(
            model,
            (example,),
            str(fp32_path),
            input_names=["input_values"],
            output_names=["logits"],
            dynamic_axes={"input_values": {1: "samples"}, "logits": {1: "frames"}},
            opset_version=ONNX_OPSET,
            dynamo=False,
        )


def quantise_aligner(fp32_path: Path, int8_path: Path) -> None:
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(
        str(fp32_path),
        str(int8_path),
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
    )


def entry(
    name: str,
    source: str,
    revision: str,
    licence: str,
    variant: str,
    files: dict[str, Path],
    root: Path,
) -> dict[str, object]:
    return {
        "name": name,
        "source": source,
        "revision": revision,
        "licence": licence,
        "variant": variant,
        "files": {
            role: {"path": str(path.relative_to(root)), "sha256": sha256(path)}
            for role, path in files.items()
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="MODEL_DIR to fill")
    parser.add_argument("--variant", choices=["int8", "fp32"], default="int8")
    parser.add_argument(
        "--keep-source",
        action="store_true",
        help="keep the PyTorch checkpoint and the other variant (evaluation)",
    )
    args = parser.parse_args()
    out: Path = args.out.resolve()
    source_dir = out / "source" / "wav2vec2-xlsr-53-espeak-cv-ft"
    fetch_aligner(source_dir)
    fp32_path = out / "aligner.fp32.onnx"
    int8_path = out / "aligner.int8.onnx"
    if not fp32_path.is_file():
        export_aligner(source_dir, fp32_path)
    if args.variant == "int8" and not int8_path.is_file():
        quantise_aligner(fp32_path, int8_path)
    vocab_path = out / "aligner.vocab.json"
    shutil.copyfile(source_dir / "vocab.json", vocab_path)
    vad_path = out / "silero_vad.onnx"
    download(VAD_URL, vad_path, VAD_SHA256)

    chosen = int8_path if args.variant == "int8" else fp32_path
    models = [
        entry(
            "aligner",
            ALIGNER_REPO,
            ALIGNER_REVISION,
            ALIGNER_LICENCE,
            args.variant,
            {"model": chosen, "vocab": vocab_path},
            out,
        ),
        entry("vad", VAD_SOURCE, VAD_REVISION, VAD_LICENCE, "fp32", {"model": vad_path}, out),
    ]
    if args.keep_source and args.variant == "int8":
        models.append(
            entry(
                "aligner_reference",
                ALIGNER_REPO,
                ALIGNER_REVISION,
                ALIGNER_LICENCE,
                "fp32",
                {"model": fp32_path, "vocab": vocab_path},
                out,
            )
        )
    (out / "manifest.json").write_text(json.dumps({"models": models}, indent=2) + "\n")
    if not args.keep_source:
        shutil.rmtree(out / "source")
        if chosen != fp32_path:
            fp32_path.unlink()


if __name__ == "__main__":
    main()
