from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_TOKEN_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore")

    audio_service_token: SecretStr = Field(min_length=MIN_TOKEN_LENGTH)
    storage_dir: Path
    log_level: Literal["debug", "info", "warning", "error"] = "info"
