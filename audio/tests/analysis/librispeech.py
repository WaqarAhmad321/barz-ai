"""LibriSpeech dev-clean utterances (CC BY 4.0) with Montreal Forced Aligner word timings,
fetched by scripts/fetch_librispeech.py into a cache outside git, turned into align
requests whose pronunciations are MFA's ARPAbet phones in the lyric engine's codes."""

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf

CACHE_DIR = Path.home() / ".cache" / "barz-audio" / "librispeech"
FETCH_HINT = "run `uv run --script scripts/fetch_librispeech.py` in audio/ first"
WORDS_PER_BAR = 8
NOT_PHONES = frozenset({"", "sil", "sp", "spn"})
ARPABET_TO_CODES: dict[str, tuple[str, ...]] = {
    "AA": ("AA",),
    "AE": ("AE",),
    "AH": ("A",),
    "AO": ("AU",),
    "AW": ("AW",),
    "AY": ("AY",),
    "EH": ("AE",),
    "ER": ("A", "R"),
    "EY": ("E",),
    "IH": ("I",),
    "IY": ("II",),
    "OW": ("O",),
    "OY": ("OY",),
    "UH": ("U",),
    "UW": ("UU",),
    "HH": ("H",),
    "W": ("V",),
}


@dataclass(frozen=True)
class Utterance:
    id: str
    audio: Path
    starts_s: list[float]
    pronunciations: list[list[str]]

    @property
    def pronounced_words(self) -> int:
        """Words with phones; MFA's <unk> words have none and align as wildcards."""
        return sum(1 for codes in self.pronunciations if codes)


def _codes(phoneme: str) -> tuple[str, ...]:
    bare = phoneme.rstrip("012")
    return ARPABET_TO_CODES.get(bare, (bare,))


def load_utterances() -> list[Utterance]:
    references = sorted(CACHE_DIR.glob("*.json"))
    if not references:
        raise FileNotFoundError(f"no LibriSpeech utterances in {CACHE_DIR}: {FETCH_HINT}")
    utterances = []
    for path in references:
        data = json.loads(path.read_text())
        pronunciations = []
        for word in data["words"]:
            phones = [
                p["phoneme"]
                for p in data["phonemes"]
                if word["start"] <= p["start"] < word["end"] and p["phoneme"] not in NOT_PHONES
            ]
            pronunciations.append([code for phone in phones for code in _codes(phone)])
        utterances.append(
            Utterance(
                id=data["id"],
                audio=path.with_suffix(".flac"),
                starts_s=[w["start"] for w in data["words"]],
                pronunciations=pronunciations,
            )
        )
    return utterances


def align_bars(utterance: Utterance) -> list[dict]:
    words = [{"pronunciations": [codes]} for codes in utterance.pronunciations]
    return [
        {
            "ref": f"bar-{index}",
            "section_ref": f"line-{index}",
            "words": words[start : start + WORDS_PER_BAR],
        }
        for index, start in enumerate(range(0, len(words), WORDS_PER_BAR))
    ]


def word_index(bar_ref: str, index: int) -> int:
    return int(bar_ref.removeprefix("bar-")) * WORDS_PER_BAR + index


def concatenated(utterances: list[Utterance], gap_s: float, path: Path) -> Utterance:
    """One long take of every utterance in turn with `gap_s` of silence between them, so
    word timings cross the aligner's 20-second window boundaries."""
    pieces: list[np.ndarray] = []
    starts: list[float] = []
    pronunciations: list[list[str]] = []
    at_s, rate = 0.0, 0
    for utterance in utterances:
        audio, rate = sf.read(utterance.audio, dtype="float32")
        starts += [at_s + start for start in utterance.starts_s]
        pronunciations += utterance.pronunciations
        pieces += [audio, np.zeros(round(gap_s * rate), dtype=np.float32)]
        at_s += audio.size / rate + gap_s
    sf.write(path, np.concatenate(pieces), rate, subtype="PCM_16")
    return Utterance(id="concatenated", audio=path, starts_s=starts, pronunciations=pronunciations)
