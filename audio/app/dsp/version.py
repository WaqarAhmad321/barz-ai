from functools import lru_cache
from importlib.metadata import version

import soundfile

DSP_VERSION = "1.0.0"
LIBRARIES = ("pedalboard", "noisereduce", "pyloudnorm", "numpy", "scipy", "soxr", "soundfile")


@lru_cache(maxsize=1)
def dsp_components() -> dict[str, str]:
    components = {"dsp": DSP_VERSION}
    components.update({name: version(name) for name in LIBRARIES})
    components["libsndfile"] = soundfile.__libsndfile_version__
    return components


@lru_cache(maxsize=1)
def dsp_version() -> str:
    """Changes whenever our code or any library that shapes the rendered samples changes."""
    return ";".join(f"{name}={value}" for name, value in dsp_components().items())
