from pathlib import Path
from typing import Literal, Self

from pydantic import Field, HttpUrl, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_TOKEN_LENGTH = 32
MAX_WORKERS = 16
MAX_THREADS_PER_WORKER = 16
MAX_RENDER_CONCURRENCY = 8
LOOPBACK_HOSTS = {"127.0.0.1", "localhost"}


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
    stems_remote_url: HttpUrl | None = None
    stems_remote_token_id: SecretStr | None = None
    stems_remote_token_secret: SecretStr | None = None

    # Compose passes an unset optional variable as an empty string.
    @field_validator(
        "stems_remote_url", "stems_remote_token_id", "stems_remote_token_secret", mode="before"
    )
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator("storage_dir", "model_dir")
    @classmethod
    def _absolute(cls, value: Path) -> Path:
        if not value.is_absolute():
            raise ValueError("must be an absolute path")
        return value

    @field_validator("stems_remote_url")
    @classmethod
    def _encrypted(cls, value: HttpUrl | None) -> HttpUrl | None:
        if value is not None and value.scheme != "https" and value.host not in LOOPBACK_HOSTS:
            raise ValueError("must be an https URL")
        return value

    @model_validator(mode="after")
    def _stems_remote_is_complete(self) -> Self:
        parts = (self.stems_remote_url, self.stems_remote_token_id, self.stems_remote_token_secret)
        if any(part is None for part in parts) and any(part is not None for part in parts):
            raise ValueError(
                "set STEMS_REMOTE_URL, STEMS_REMOTE_TOKEN_ID and STEMS_REMOTE_TOKEN_SECRET "
                "together, or none of them"
            )
        return self
