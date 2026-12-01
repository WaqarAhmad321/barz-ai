from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_TOKEN_LENGTH = 32
MAX_WORKERS = 16
MAX_THREADS_PER_WORKER = 16
MAX_RENDER_CONCURRENCY = 8


class Settings(BaseSettings):
    # A rejected value is often a secret, so validation errors never echo what was entered.
    model_config = SettingsConfigDict(
        env_file=None, extra="ignore", frozen=True, hide_input_in_errors=True
    )

    audio_service_token: SecretStr = Field(min_length=MIN_TOKEN_LENGTH)
    storage_dir: Path
    model_dir: Path
    audio_workers: int = Field(default=2, ge=1, le=MAX_WORKERS)
    audio_threads_per_worker: int = Field(default=2, ge=1, le=MAX_THREADS_PER_WORKER)
    mix_render_concurrency: int = Field(default=2, ge=1, le=MAX_RENDER_CONCURRENCY)
    log_level: Literal["debug", "info", "warning", "error"] = "info"

    @field_validator("storage_dir", "model_dir")
    @classmethod
    def _absolute(cls, value: Path) -> Path:
        if not value.is_absolute():
            raise ValueError("must be an absolute path")
        return value
