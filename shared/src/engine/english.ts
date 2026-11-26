import { isVowel, type Consonant, type Phone, type Syllable } from "./phones.js";

export interface StressedPhone {
  readonly phone: Phone;
  readonly stress: 0 | 1;
}

const ARPABET_SIMPLE: Readonly<Record<string, Phone>> = {
  IY: "II",
  IH: "I",
  EY: "E",
  EH: "AE",
  AE: "AE",
  AA: "AA",
  AO: "AU",
  OW: "O",
  UH: "U",
  UW: "UU",
  AH: "A",
  AX: "A",
  AY: "AY",
  AW: "AW",
  OY: "OY",
  P: "P",
  B: "B",
  T: "T",
  D: "D",
  K: "K",
  G: "G",
  F: "F",
  V: "V",
  TH: "TH",
  DH: "DH",
  S: "S",
  Z: "Z",
  SH: "SH",
  ZH: "ZH",
  CH: "CH",
  JH: "JH",
  M: "M",
  N: "N",
  NG: "NG",
  L: "L",
  R: "R",
  W: "V",
  Y: "Y",
  HH: "H",
};

/** Maps CMU ARPAbet (`S T R IY1 T`) into the shared sound set: `ER` becomes `A`+`R`, `W` becomes `V`, primary stress is kept. Returns null on an unknown symbol. */
export function fromArpabet(arpabet: string): StressedPhone[] | null {
  const out: StressedPhone[] = [];
  for (const symbol of arpabet.trim().split(/\s+/u)) {
    if (symbol.length === 0) continue;
    const digit = /[012]$/u.exec(symbol)?.[0];
    const base = digit === undefined ? symbol : symbol.slice(0, -1);
    const stress: 0 | 1 = digit === "1" ? 1 : 0;
    if (base === "ER") {
      out.push({ phone: "A", stress }, { phone: "R", stress: 0 });
      continue;
    }
    const phone = ARPABET_SIMPLE[base];
    if (phone === undefined) return null;
    out.push({ phone, stress: isVowel(phone) ? stress : 0 });
  }
  return out;
}

const LEGAL_ONSETS: ReadonlySet<string> = new Set([
  "P R",
  "P L",
  "B R",
  "B L",
  "T R",
  "D R",
  "K R",
  "K L",
  "G R",
  "G L",
  "F R",
  "F L",
  "TH R",
  "SH R",
  "S P",
  "S T",
  "S K",
  "S M",
  "S N",
  "S L",
  "S V",
  "S F",
  "T V",
  "D V",
  "K V",
  "G V",
  "TH V",
  "P Y",
  "B Y",
  "F Y",
  "V Y",
  "M Y",
  "K Y",
  "H Y",
  "G Y",
  "S P R",
  "S P L",
  "S T R",
  "S K R",
  "S K V",
  "S K Y",
  "S P Y",
]);

function isLegalOnset(consonants: readonly Consonant[]): boolean {
  if (consonants.length === 0) return true;
  if (consonants.length === 1) return consonants[0] !== "NG";
  return LEGAL_ONSETS.has(consonants.join(" "));
}

/** Syllabifies a phone sequence by maximal onset, keeping English primary stress on its nucleus. */
export function syllabifyEnglish(phones: readonly StressedPhone[]): Syllable[] {
  const syllables: Syllable[] = [];
  let pending: Consonant[] = [];
  for (const { phone, stress } of phones) {
    if (!isVowel(phone)) {
      pending.push(phone);
      continue;
    }
    let onset = pending;
    const previous = syllables.at(-1);
    if (previous !== undefined) {
      let split = 0;
      while (split < pending.length && !isLegalOnset(pending.slice(split))) split++;
      onset = pending.slice(split);
      if (split > 0) {
        syllables[syllables.length - 1] = {
          ...previous,
          coda: [...previous.coda, ...pending.slice(0, split)],
        };
      }
    }
    syllables.push({ onset, nucleus: phone, coda: [], stress, nasal: false });
    pending = [];
  }
  const last = syllables.at(-1);
  if (last !== undefined && pending.length > 0) {
    syllables[syllables.length - 1] = { ...last, coda: [...last.coda, ...pending] };
  }
  return syllables;
}

/** Letter-to-sound output has no stress; English words without a dictionary entry are stressed on their first syllable, the common case for the slang that reaches this path. */
export function stressFirstSyllable(phones: readonly Phone[]): StressedPhone[] {
  let stressed = false;
  return phones.map((phone) => {
    if (isVowel(phone) && !stressed) {
      stressed = true;
      return { phone, stress: 1 };
    }
    return { phone, stress: 0 };
  });
}
