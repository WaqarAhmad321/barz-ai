"""The GPU splitter: the audio service's own Demucs code on a Modal T4 (ADR 0016).

Deploy from `audio/` with `uv run modal deploy -m modal_app.stems`; the setup steps are in
docs/runbooks/deploy.md, section 16."""

from typing import Any

import modal

APP_NAME = "barz-stems"
GPU = "T4"
TORCH_HOME = "/models/torch"
# The versions in uv.lock, so the GPU and CPU paths run the same model code. PyPI's torch wheel is
# the CUDA build.
PACKAGES = (
    "demucs==4.0.1",
    "fastapi==0.165.0",
    "numpy==2.5.5",
    "soundfile==0.14.0",
    "torch==2.9.1",
    "torchaudio==2.9.1",
)
MAX_CONTAINERS = 1
IDLE_WINDOW_S = 30
SPLIT_TIMEOUT_S = 180
STARTUP_TIMEOUT_S = 180

image = (
    modal.Image.debian_slim(python_version="3.12")
    .uv_pip_install(*PACKAGES)
    .env({"TORCH_HOME": TORCH_HOME})
    .run_commands("python -c \"from demucs.pretrained import get_model; get_model('htdemucs')\"")
    .add_local_python_source("app")
)
app = modal.App(APP_NAME, image=image)


@app.cls(
    gpu=GPU,
    cpu=2.0,
    memory=4096,
    min_containers=0,
    max_containers=MAX_CONTAINERS,
    scaledown_window=IDLE_WINDOW_S,
    timeout=SPLIT_TIMEOUT_S,
    startup_timeout=STARTUP_TIMEOUT_S,
)
class StemSplitter:
    @modal.enter()
    def load(self) -> None:
        from app.stems.separator import load_model

        load_model()

    @modal.asgi_app(label=APP_NAME, requires_proxy_auth=True)
    def web(self) -> Any:  # noqa: ANN401
        import torch

        from app.stems.gpu_service import create_gpu_service
        from app.stems.separator import DemucsSeparator

        return create_gpu_service(DemucsSeparator("cuda").separate, torch.cuda.get_device_name())
