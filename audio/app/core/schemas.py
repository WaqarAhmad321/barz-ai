from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints

STORAGE_KEY_PATTERN = r"^[a-z]+/[0-9a-f]{2}/[0-9a-f]{32}\.[a-z0-9]{1,5}$"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


StorageKey = Annotated[str, StringConstraints(max_length=512)]
