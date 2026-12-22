export interface MetricEntry {
  readonly name: string;
  readonly measures: string;
  readonly limits: string;
}

// What every analysis number measures and where it fails, shown on its card.
export const METRIC_CATALOGUE = {
  bpm: {
    name: "BPM and candidates",
    measures: "Beats per minute of the strongest periodicity; half and double readings.",
    limits: "Octave errors are common: a half-time trap beat reads as 70 or 140. Confirm it.",
  },
  grid: {
    name: "Grid and the one",
    measures: "Where each beat and measure starts.",
    limits: "Assumes 4/4; downbeat guesses fail on sparse intros; live-played beats drift.",
  },
  key: {
    name: "Key",
    measures: "Best match of the harmony to major and minor key profiles.",
    limits: "Confuses relative keys; atonal or one-note 808 beats give low confidence.",
  },
  beat_loudness: {
    name: "Beat loudness, true peak, LRA",
    measures: "ITU-R BS.1770 loudness, inter-sample peak, loudness spread (EBU Tech 3342).",
    limits: "Describes the file, not how loud it feels against a vocal.",
  },
  energy: {
    name: "Energy",
    measures: "Onset density and spectral flux per measure, loudness-normalised.",
    limits: "Not musical intensity as a listener judges it.",
  },
  sections: {
    name: "Sections",
    measures: "Where the beat's texture changes and which parts repeat.",
    limits: "Letters, not verse or chorus; hints are guesses.",
  },
  vocal_room: {
    name: "Vocal room",
    measures: "Share of the beat's energy in the 1–4 kHz vocal range.",
    limits: "A crowded range is a mixing hint, not a fault.",
  },
  pocket: {
    name: "Pocket",
    measures: "Median deviation of words from the grid.",
    limits: "Laid back or pushing is a style; uncalibrated latency shifts it.",
  },
  tightness: {
    name: "Tightness",
    measures: "Median distance of words from the pocket.",
    limits: "Needs confident words; syncopation finer than the grid reads as loose.",
  },
  bar_class: {
    name: "Bar class",
    measures: "A bar's mean deviation and drift against the take's own pocket.",
    limits:
      "Three or more confident words needed; fast flows of tiny syllables are timed less precisely.",
  },
  subdivision: {
    name: "Subdivision",
    measures: "Whether a bar fits straight or triplet subdivisions better.",
    limits: "Swing and mixed flows can sit between the two.",
  },
  pauses: {
    name: "Pauses and breaths",
    measures: "Gaps between words; breath-like noise in them.",
    limits: "Quiet breaths under the noise floor are missed; some fricatives look like breaths.",
  },
  longest_run: {
    name: "Longest run",
    measures: "Longest vocal stretch without a detected breath or a rest of a second.",
    limits: "Missed breaths make it look longer.",
  },
  syllables: {
    name: "Syllables delivered",
    measures: "Vowel energy peaks counted in a bar.",
    limits:
      "Merged fast syllables undercount; the written count is the engine's estimate for Roman Urdu.",
  },
  clarity: {
    name: "Clarity flags",
    measures: "Words the aligner could not place confidently, and muffled consonant energy.",
    limits:
      "Accents, slang spellings, bleed and whispered styles raise flags; not a pronunciation score.",
  },
  pitch: {
    name: "Pitch",
    measures: "Notes of sustained sung parts and their distance from the key.",
    limits: "Only for sung parts; breathy or distorted voices give octave slips.",
  },
  double_sync: {
    name: "Double sync",
    measures: "Timing difference between a double and the best main.",
    limits: "Needs both aligned on the same bars.",
  },
  take_loudness: {
    name: "Loudness and peaks (take)",
    measures: "Integrated loudness, sample and true peak.",
    limits: "Raw takes are meant to be quieter than a master.",
  },
  clipping: {
    name: "Clipping",
    measures: "Runs of 3 or more samples at full scale.",
    limits: "A lossy upload can hide or fake clips.",
  },
  noise: {
    name: "Noise floor and SNR",
    measures: "Level of the quietest non-vocal parts; vocal level above it.",
    limits: "Needs 2 seconds of non-vocal audio.",
  },
  hum: {
    name: "Hum",
    measures: "Narrow peaks at 50/100/150 Hz (or 60/120/180 Hz) in silences.",
    limits: "Bass notes in bleed can mimic hum.",
  },
  plosives: {
    name: "Plosives",
    measures: "Bursts below 120 Hz at word starts.",
    limits: "Kick drum bleed can trigger it.",
  },
  sibilance: {
    name: "Sibilance",
    measures: "Short 5–10 kHz bursts well above the take's norm.",
    limits: "Bright mics and some styles raise counts; a hint for the de-esser.",
  },
  room: {
    name: "Room",
    measures: "How fast sound decays after phrase ends.",
    limits: "Needs clear phrase ends; an estimate, not a measurement of the room.",
  },
  bandwidth: {
    name: "Bandwidth",
    measures: "Highest frequency carrying real energy.",
    limits: "Low values usually mean a Bluetooth headset mic or a phone call codec.",
  },
  bleed: {
    name: "Beat bleed",
    measures: "How much of the beat is audible in the take.",
    limits: "Only measured against the take's own beat.",
  },
} as const satisfies Record<string, MetricEntry>;

export type MetricKey = keyof typeof METRIC_CATALOGUE;
