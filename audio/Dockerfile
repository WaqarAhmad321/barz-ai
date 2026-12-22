FROM ghcr.io/astral-sh/uv:python3.12-trixie-slim AS models

ENV UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=0

WORKDIR /build
COPY scripts/fetch_models.py scripts/fetch_models.py.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv run --locked --script fetch_models.py --out /models --variant int8

FROM ghcr.io/astral-sh/uv:python3.12-trixie-slim AS builder

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=0

WORKDIR /app

RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-dev --no-install-project --no-editable

COPY pyproject.toml uv.lock ./
COPY app ./app

RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev --no-editable

# The Demucs weights are baked in (torch.hub checks their hash on download), so a split never
# reaches the internet at run time.
RUN TORCH_HOME=/torch /app/.venv/bin/python -c "from demucs.pretrained import get_model; get_model('htdemucs')"

FROM python:3.12-slim-trixie

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data/storage \
    && chown 10001:10001 /data/storage

COPY --from=builder /app/.venv /app/.venv
COPY --from=models /models /models
COPY --from=builder /torch /models/torch

ENV STORAGE_DIR=/data/storage \
    MODEL_DIR=/models \
    TORCH_HOME=/models/torch \
    HF_HUB_OFFLINE=1 \
    PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    NUMBA_CACHE_DIR=/tmp/numba-cache

WORKDIR /app
COPY app ./app
USER 10001

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=240s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/health/ready', timeout=3)"]

CMD ["sh", "-c", "t=\"${AUDIO_THREADS_PER_WORKER:-2}\"; export OMP_NUM_THREADS=\"$t\" OPENBLAS_NUM_THREADS=\"$t\" MKL_NUM_THREADS=\"$t\" NUMBA_NUM_THREADS=\"$t\"; exec uvicorn --factory app.main:create_app --host 0.0.0.0 --port 8000 --workers \"${AUDIO_WORKERS:-2}\""]
