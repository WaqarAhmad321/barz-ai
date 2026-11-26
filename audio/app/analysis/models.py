from typing import Literal

from app.core.schemas import StrictModel

SubjectKind = Literal["beat", "take"]
Status = Literal["ok", "check", "problem"]


class OutputFile(StrictModel):
    key: str
    bytes: int
    sha256: str
    mime: str
    ext: str
