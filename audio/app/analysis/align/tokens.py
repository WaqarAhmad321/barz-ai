"""One table from the lyric engine's phone codes (lyric-engine spec 7.2) to the IPA tokens of
facebook/wav2vec2-xlsr-53-espeak-cv-ft. Each code accepts every token a speaker of Roman
Urdu or English might realise it as; the trellis scores a phone by its best accepted token.
espeak writes some sequences as one token (rhotic ɚ and ɔːɹ, syllabic əl, the flap ɾ), so
each code of such a sequence accepts that token."""

import numpy as np

PHONE_TOKENS: dict[str, tuple[str, ...]] = {
    "P": ("p",),
    "B": ("b",),
    "T": ("t", "ʈ", "t̪", "ɾ"),
    "D": ("d", "ɖ", "ɾ"),
    "K": ("k", "q"),
    "G": ("ɡ",),
    "X": ("x",),
    "GH": ("ɣ",),
    "F": ("f",),
    "V": ("v", "w", "ʋ"),
    "S": ("s",),
    "Z": ("z",),
    "SH": ("ʃ",),
    "ZH": ("ʒ",),
    "CH": ("tʃ",),
    "JH": ("dʒ",),
    "M": ("m",),
    "N": ("n",),
    "NG": ("ŋ",),
    "L": ("l", "əl"),
    "R": ("ɹ", "r", "ɾ", "ɽ", "ɚ", "ɜː", "ɑːɹ", "ɔːɹ", "ɛɹ", "ɪɹ", "ʊɹ"),
    "Y": ("j",),
    "H": ("h",),
    "TH": ("θ", "t̪"),
    "DH": ("ð", "d"),
    "I": ("ɪ", "i", "ᵻ", "ɪɹ"),
    "II": ("iː", "i:", "i"),
    "U": ("ʊ", "u", "ʊɹ"),
    "UU": ("uː", "u:", "u"),
    "E": ("eː", "e:", "e", "eɪ"),
    "AE": ("ɛ", "ɛː", "æ", "e", "ɛɹ"),
    "A": ("ə", "ʌ", "ɐ", "ɚ", "ɜː", "əl"),
    "AA": ("aː", "a", "ɑ", "ɑː", "ɑ:", "ɑːɹ"),
    "O": ("oː", "o:", "o", "oʊ", "əʊ"),
    "AU": ("ɔː", "ɔ", "ɑ", "oː", "ɔːɹ"),
    "AY": ("aɪ",),
    "AW": ("aʊ",),
    "OY": ("ɔɪ",),
}
NASAL_TOKENS: dict[str, tuple[str, ...]] = {
    "AA": ("ɑ̃",),
    "AU": ("ɔ̃",),
    "AE": ("ɛ̃",),
    "UU": ("ũ",),
    "U": ("ũ",),
}
VOWELS = frozenset({"I", "II", "U", "UU", "E", "AE", "A", "AA", "O", "AU", "AY", "AW", "OY"})
STRESS_MARK = "'"
NASAL_MARK = "~"


def normalise_code(code: str) -> tuple[str, bool]:
    """Strips the stress mark and splits off the nasal mark: "'AA~" -> ("AA", True)."""
    bare = code.replace(STRESS_MARK, "")
    nasal = bare.endswith(NASAL_MARK)
    return bare.removesuffix(NASAL_MARK), nasal


def is_known(code: str) -> bool:
    return normalise_code(code)[0] in PHONE_TOKENS


def is_vowel(code: str) -> bool:
    return normalise_code(code)[0] in VOWELS


def accepted_tokens(code: str) -> tuple[str, ...]:
    """Every IPA token a code may be realised as; a nasal-marked vowel also accepts its
    nasalised token, so hearing the nasal vowel for AA~ is the expected sound."""
    bare, nasal = normalise_code(code)
    tokens = PHONE_TOKENS.get(bare, ())
    return tokens + NASAL_TOKENS.get(bare, ()) if nasal else tokens


def token_ids(code: str, vocabulary: dict[str, int]) -> list[int]:
    return [vocabulary[t] for t in accepted_tokens(code) if t in vocabulary]


def class_scores(log_posteriors: np.ndarray, classes: list[list[int]]) -> np.ndarray:
    """Frames x classes: each class scores a frame by its best accepted token."""
    out = np.empty((log_posteriors.shape[0], len(classes)), dtype=np.float32)
    for index, ids in enumerate(classes):
        out[:, index] = log_posteriors[:, ids].max(axis=1)
    return out
