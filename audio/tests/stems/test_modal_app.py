import tomllib
from pathlib import Path

from modal_app import stems

UV_LOCK = Path(__file__).parents[2] / "uv.lock"


def test_the_gpu_image_pins_the_locked_versions() -> None:
    locked: dict[str, set[str]] = {}
    for package in tomllib.loads(UV_LOCK.read_text())["package"]:
        # The local CPU build of torch is locked as 2.9.1+cpu.
        locked.setdefault(package["name"], set()).add(package["version"].split("+")[0])
    for requirement in stems.PACKAGES:
        name, version = requirement.split("==")
        assert locked[name] == {version}, name
