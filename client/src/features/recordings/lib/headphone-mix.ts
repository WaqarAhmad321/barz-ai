const DB_PER_GAIN_DECADE = 20;
const DECAY_DB = 60;
// A fixed seed: the monitor's room sounds the same on every visit.
const NOISE_SEED = 20_071;
const NOISE_MULTIPLIER = 48_271;
const NOISE_MODULUS = 2_147_483_647;

// A headphone knob at its lowest step is off, not just quiet.
export const HEADPHONE_OFF_DB = -40;
export const HEADPHONE_MAX_DB = 6;

export function dbToGain(db: number): number {
  return 10 ** (db / DB_PER_GAIN_DECADE);
}

// The level a headphone knob asks for in dB: silent at its lowest step.
export function headphoneDb(db: number): number {
  return db <= HEADPHONE_OFF_DB ? Number.NEGATIVE_INFINITY : db;
}

export function signedDb(db: number): string {
  return `${db > 0 ? "+" : db < 0 ? "−" : ""}${String(Math.abs(db))} dB`;
}

export function headphoneText(db: number): string {
  return db <= HEADPHONE_OFF_DB ? "Off" : signedDb(db);
}

// A small room as decaying noise, different in each ear, for a convolver (which evens its level).
export function reverbImpulse(
  sampleRate: number,
  seconds: number,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  let state = NOISE_SEED;
  const noise = () => {
    state = (state * NOISE_MULTIPLIER) % NOISE_MODULUS;
    return (state / NOISE_MODULUS) * 2 - 1;
  };
  const ear = () =>
    Float32Array.from(
      { length: Math.round(sampleRate * seconds) },
      (_, index) => noise() * dbToGain((-DECAY_DB * index) / (sampleRate * seconds)),
    );
  return [ear(), ear()];
}
