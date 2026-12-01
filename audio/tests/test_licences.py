import re
from importlib import metadata

ALLOWED = re.compile(
    r"\b(MIT|BSD|Apache|ISC|PSF|Python Software Foundation|MPL|Mozilla|Unlicense|Zlib|CC0|"
    r"HPND|Historical Permission|LGPL|Lesser General Public)\b",
    re.IGNORECASE,
)
DENIED = re.compile(r"\b(AGPL|Affero|Non-?Commercial|CC-BY-NC)\b", re.IGNORECASE)
GPL = re.compile(r"\bGPL|General Public License", re.IGNORECASE)
CONSCIOUS_GPL = {"pedalboard"}


def _licence_text(dist: metadata.Distribution) -> str:
    meta = dist.metadata
    parts = [meta.get("License-Expression") or "", (meta.get("License") or "")[:200]]
    parts += [c for c in meta.get_all("Classifier") or [] if c.startswith("License ::")]
    return " ".join(parts)


def test_installed_licences_allowed() -> None:
    problems = []
    for dist in metadata.distributions():
        name = (dist.metadata["Name"] or "").lower()
        text = _licence_text(dist)
        if DENIED.search(text):
            problems.append(f"{name}: denied licence ({text[:80]})")
        elif GPL.search(text) and not ALLOWED.search(text) and name not in CONSCIOUS_GPL:
            problems.append(f"{name}: GPL outside the recorded exception ({text[:80]})")
        elif not ALLOWED.search(text) and not GPL.search(text):
            problems.append(f"{name}: unknown licence ({text[:80]!r})")
    assert problems == []
