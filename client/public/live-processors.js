/* global AudioWorkletProcessor, registerProcessor, sampleRate */
// The live mixer's own DSP, run on the audio rendering thread: a downward expander (gate), a
// split-band de-esser, a sidechain ducker and a lookahead brickwall limiter. Live mode approximates
// the audio service's render (docs/specs/mix.md §3); exports still come from the server.
// It is a same-origin file because the production Content-Security-Policy (script-src 'self')
// refuses worklet modules from blob: URLs. It is a plain script so tests can run it unchanged.

const SILENCE_DB = -120;
const MIN_AMPLITUDE = 1e-6;
const MIN_POWER = 1e-12;
const MS_PER_SECOND = 1000;
const BUTTERWORTH_Q = Math.SQRT1_2;
const NYQUIST_GUARD = 0.45;
const MIN_BAND_RATIO = 1.05;
const DISPOSE_MESSAGE = "dispose";

const GATE_ATTACK_MS = 1;
const GATE_RELEASE_MS = 120;
const GATE_FLOOR_DB = -80;

const DEESS_BAND_ATTACK_MS = 1;
const DEESS_BAND_RELEASE_MS = 60;
const DEESS_FULL_ATTACK_MS = 5;
const DEESS_FULL_RELEASE_MS = 120;
const DEESS_KNEE_DB = 3;

const DUCK_ATTACK_MS = 10;
const DUCK_RELEASE_MS = 100;
const DUCK_RATIO = 4;
const DUCK_KNEE_DB = 6;
const DUCK_PRESENCE_LOW_HZ = 1000;
const DUCK_PRESENCE_HIGH_HZ = 5000;

const LIMITER_LOOKAHEAD_MS = 5;
const LIMITER_RELEASE_MS = 50;

function dbToGain(db) {
  return Math.pow(10, db / 20);
}

function amplitudeToDb(amplitude) {
  return amplitude > MIN_AMPLITUDE ? 20 * Math.log10(amplitude) : SILENCE_DB;
}

function powerToDb(power) {
  return power > MIN_POWER ? 10 * Math.log10(power) : SILENCE_DB;
}

// The one-pole coefficient that moves 63% of the way to a new value in `ms`.
function smoothingCoefficient(ms, rate) {
  return Math.exp(-MS_PER_SECOND / (ms * rate));
}

function follow(envelope, value, attack, release) {
  const coefficient = value > envelope ? attack : release;
  return coefficient * envelope + (1 - coefficient) * value;
}

// Downward expansion: every dB under the threshold becomes `ratio` dB under it.
function expanderGainDb(levelDb, thresholdDb, ratio) {
  if (levelDb >= thresholdDb) {
    return 0;
  }
  return Math.max(GATE_FLOOR_DB, (levelDb - thresholdDb) * (ratio - 1));
}

// A soft-knee compressor curve's gain reduction for a level `overDb` above threshold, capped.
function reductionDb(overDb, ratio, kneeDb, depthDb) {
  const slope = 1 - 1 / ratio;
  const half = kneeDb / 2;
  let reduction = 0;
  if (overDb >= half) {
    reduction = overDb * slope;
  } else if (overDb > -half) {
    reduction = ((overDb + half) ** 2 / (2 * kneeDb)) * slope;
  }
  return Math.min(depthDb, reduction);
}

function sampleAt(input, channel, frame) {
  if (input === undefined || input.length === 0) {
    return 0;
  }
  return (input[channel] ?? input[0])[frame];
}

function framesOf(outputs) {
  return outputs[0]?.[0]?.length ?? 0;
}

// RBJ cookbook second-order Butterworth low-pass or high-pass coefficients.
function butterworth(kind, frequency, rate) {
  const w0 = (2 * Math.PI * Math.min(frequency, rate * NYQUIST_GUARD)) / rate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * BUTTERWORTH_Q);
  const a0 = 1 + alpha;
  const edge = kind === "lowpass" ? (1 - cos) / 2 : (1 + cos) / 2;
  const middle = kind === "lowpass" ? 1 - cos : -(1 + cos);
  return {
    b0: edge / a0,
    b1: middle / a0,
    b2: edge / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function crossoverCoefficients(frequency, rate) {
  return {
    low: butterworth("lowpass", frequency, rate),
    high: butterworth("highpass", frequency, rate),
  };
}

function bandCoefficients(lowHz, highHz, rate) {
  const upperHz = Math.max(highHz, lowHz * MIN_BAND_RATIO);
  return {
    lowHz,
    highHz,
    lower: crossoverCoefficients(lowHz, rate),
    upper: crossoverCoefficients(upperHz, rate),
  };
}

class Section {
  constructor() {
    this.z1 = 0;
    this.z2 = 0;
  }

  step(c, x) {
    const y = c.b0 * x + this.z1;
    this.z1 = c.b1 * x - c.a1 * y + this.z2;
    this.z2 = c.b2 * x - c.a2 * y;
    return y;
  }
}

// A 4th-order Linkwitz-Riley crossover: low + high sum to an allpass, so the bands stay in phase.
class Crossover {
  constructor() {
    this.lowSections = [new Section(), new Section()];
    this.highSections = [new Section(), new Section()];
    this.low = 0;
    this.high = 0;
  }

  step(c, x) {
    const [l1, l2] = this.lowSections;
    const [h1, h2] = this.highSections;
    this.low = l2.step(c.low, l1.step(c.low, x));
    this.high = h2.step(c.high, h1.step(c.high, x));
  }
}

// Below `lowHz`, the band, and above it. The low part also runs through the upper crossover's
// allpass, so low + band + high is flat and a band gain of 1 changes no level.
class ThreeBandSplit {
  constructor() {
    this.lower = new Crossover();
    this.upper = new Crossover();
    this.compensation = new Crossover();
    this.low = 0;
    this.band = 0;
    this.high = 0;
  }

  step(c, x) {
    this.lower.step(c.lower, x);
    this.upper.step(c.upper, this.lower.high);
    this.compensation.step(c.upper, this.lower.low);
    this.low = this.compensation.low + this.compensation.high;
    this.band = this.upper.low;
    this.high = this.upper.high;
  }

  output(bandGain) {
    return this.low + bandGain * this.band + this.high;
  }
}

// The minimum of the last `length` values pushed, in O(1) amortised per value.
class SlidingMinimum {
  constructor(length) {
    this.length = length;
    this.values = new Float64Array(length + 1);
    this.indices = new Float64Array(length + 1);
    this.head = 0;
    this.size = 0;
    this.count = 0;
  }

  push(value) {
    const capacity = this.values.length;
    while (this.size > 0 && this.values[(this.head + this.size - 1) % capacity] >= value) {
      this.size -= 1;
    }
    const slot = (this.head + this.size) % capacity;
    this.values[slot] = value;
    this.indices[slot] = this.count;
    this.size += 1;
    while (this.indices[this.head] <= this.count - this.length) {
      this.head = (this.head + 1) % capacity;
      this.size -= 1;
    }
    this.count += 1;
    return this.values[this.head];
  }
}

class LiveProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.port.onmessage = (event) => {
      if (event.data === DISPOSE_MESSAGE) {
        this.alive = false;
      }
    };
  }
}

class GateProcessor extends LiveProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "threshold_db",
        defaultValue: -60,
        minValue: -100,
        maxValue: 0,
        automationRate: "k-rate",
      },
      { name: "ratio", defaultValue: 2, minValue: 1, maxValue: 8, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.envelope = 0;
    this.attack = smoothingCoefficient(GATE_ATTACK_MS, sampleRate);
    this.release = smoothingCoefficient(GATE_RELEASE_MS, sampleRate);
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    const thresholdDb = parameters.threshold_db[0];
    const ratio = parameters.ratio[0];
    for (let frame = 0; frame < framesOf(outputs); frame += 1) {
      let peak = 0;
      for (const channel of input) {
        peak = Math.max(peak, Math.abs(channel[frame]));
      }
      this.envelope = follow(this.envelope, peak, this.attack, this.release);
      const gain = dbToGain(expanderGainDb(amplitudeToDb(this.envelope), thresholdDb, ratio));
      for (let channel = 0; channel < output.length; channel += 1) {
        output[channel][frame] = sampleAt(input, channel, frame) * gain;
      }
    }
    return this.alive;
  }
}

// Split-band de-essing: the band's level relative to the whole signal drives a gain on the band only.
class DeEsserProcessor extends LiveProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "low_hz",
        defaultValue: 5000,
        minValue: 1000,
        maxValue: 16000,
        automationRate: "k-rate",
      },
      {
        name: "high_hz",
        defaultValue: 10000,
        minValue: 2000,
        maxValue: 20000,
        automationRate: "k-rate",
      },
      {
        name: "threshold_rel_db",
        defaultValue: -16,
        minValue: -60,
        maxValue: 0,
        automationRate: "k-rate",
      },
      { name: "ratio", defaultValue: 5, minValue: 1, maxValue: 20, automationRate: "k-rate" },
      { name: "depth_db", defaultValue: 10, minValue: 0, maxValue: 24, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.splits = [];
    this.coefficients = null;
    this.bandPower = 0;
    this.fullPower = 0;
    this.bandAttack = smoothingCoefficient(DEESS_BAND_ATTACK_MS, sampleRate);
    this.bandRelease = smoothingCoefficient(DEESS_BAND_RELEASE_MS, sampleRate);
    this.fullAttack = smoothingCoefficient(DEESS_FULL_ATTACK_MS, sampleRate);
    this.fullRelease = smoothingCoefficient(DEESS_FULL_RELEASE_MS, sampleRate);
  }

  tune(lowHz, highHz) {
    const current = this.coefficients;
    if (current === null || current.lowHz !== lowHz || current.highHz !== highHz) {
      this.coefficients = bandCoefficients(lowHz, highHz, sampleRate);
    }
    return this.coefficients;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    const coefficients = this.tune(parameters.low_hz[0], parameters.high_hz[0]);
    const thresholdDb = parameters.threshold_rel_db[0];
    const ratio = parameters.ratio[0];
    const depthDb = parameters.depth_db[0];
    while (this.splits.length < output.length) {
      this.splits.push(new ThreeBandSplit());
    }
    for (let frame = 0; frame < framesOf(outputs); frame += 1) {
      let band = 0;
      let full = 0;
      for (let channel = 0; channel < output.length; channel += 1) {
        const x = sampleAt(input, channel, frame);
        const split = this.splits[channel];
        split.step(coefficients, x);
        band += split.band * split.band;
        full += x * x;
      }
      this.bandPower = follow(this.bandPower, band, this.bandAttack, this.bandRelease);
      this.fullPower = follow(this.fullPower, full, this.fullAttack, this.fullRelease);
      const overDb = powerToDb(this.bandPower) - powerToDb(this.fullPower) - thresholdDb;
      const gain = dbToGain(-reductionDb(overDb, ratio, DEESS_KNEE_DB, depthDb));
      for (let channel = 0; channel < output.length; channel += 1) {
        output[channel][frame] = this.splits[channel].output(gain);
      }
    }
    return this.alive;
  }
}

// Input 0 is the programme, input 1 the key. With `presence` at 1 only 1-5 kHz dips, else all of it.
class DuckerProcessor extends LiveProcessor {
  static get parameterDescriptors() {
    return [
      { name: "depth_db", defaultValue: 0, minValue: 0, maxValue: 24, automationRate: "k-rate" },
      {
        name: "threshold_db",
        defaultValue: -40,
        minValue: -80,
        maxValue: 0,
        automationRate: "k-rate",
      },
      { name: "presence", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.splits = [];
    this.coefficients = bandCoefficients(DUCK_PRESENCE_LOW_HZ, DUCK_PRESENCE_HIGH_HZ, sampleRate);
    this.keyPower = 0;
    this.attack = smoothingCoefficient(DUCK_ATTACK_MS, sampleRate);
    this.release = smoothingCoefficient(DUCK_RELEASE_MS, sampleRate);
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const key = inputs[1] ?? [];
    const output = outputs[0];
    const depthDb = parameters.depth_db[0];
    const thresholdDb = parameters.threshold_db[0];
    const presence = parameters.presence[0] >= 0.5;
    while (this.splits.length < output.length) {
      this.splits.push(new ThreeBandSplit());
    }
    for (let frame = 0; frame < framesOf(outputs); frame += 1) {
      let power = 0;
      for (const channel of key) {
        power += channel[frame] * channel[frame];
      }
      this.keyPower = follow(
        this.keyPower,
        power / Math.max(1, key.length),
        this.attack,
        this.release,
      );
      const overDb = powerToDb(this.keyPower) - thresholdDb;
      const gain = dbToGain(-reductionDb(overDb, DUCK_RATIO, DUCK_KNEE_DB, depthDb));
      for (let channel = 0; channel < output.length; channel += 1) {
        const x = sampleAt(input, channel, frame);
        const split = this.splits[channel];
        split.step(this.coefficients, x);
        output[channel][frame] = presence ? split.output(gain) : x * gain;
      }
    }
    return this.alive;
  }
}

// A stereo-linked brickwall limiter. The gain is the windowed minimum of the gain each sample
// needs, with release smoothing, averaged over the lookahead; the audio is delayed by the
// lookahead, so every averaged term is at most the gain the delayed sample needs.
class LimiterProcessor extends LiveProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "ceiling_db",
        defaultValue: -1,
        minValue: -24,
        maxValue: 0,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.lookahead = Math.max(1, Math.round((LIMITER_LOOKAHEAD_MS / MS_PER_SECOND) * sampleRate));
    this.release = smoothingCoefficient(LIMITER_RELEASE_MS, sampleRate);
    this.minimum = new SlidingMinimum(this.lookahead + 1);
    this.held = new Float64Array(this.lookahead).fill(1);
    this.heldSum = this.lookahead;
    this.smoothed = 1;
    this.lines = [];
    this.position = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    const ceiling = dbToGain(parameters.ceiling_db[0]);
    while (this.lines.length < output.length) {
      this.lines.push(new Float32Array(this.lookahead));
    }
    for (let frame = 0; frame < framesOf(outputs); frame += 1) {
      let peak = 0;
      for (let channel = 0; channel < output.length; channel += 1) {
        peak = Math.max(peak, Math.abs(sampleAt(input, channel, frame)));
      }
      const needed = peak > ceiling ? ceiling / peak : 1;
      const minimum = this.minimum.push(needed);
      this.smoothed = Math.min(minimum, this.release * this.smoothed + (1 - this.release));
      this.heldSum += this.smoothed - this.held[this.position];
      this.held[this.position] = this.smoothed;
      const gain = Math.min(1, this.heldSum / this.lookahead);
      for (let channel = 0; channel < output.length; channel += 1) {
        const line = this.lines[channel];
        const delayed = line[this.position] * gain;
        line[this.position] = sampleAt(input, channel, frame);
        output[channel][frame] = Math.max(-ceiling, Math.min(ceiling, delayed));
      }
      this.position = (this.position + 1) % this.lookahead;
    }
    return this.alive;
  }
}

registerProcessor("barz-gate", GateProcessor);
registerProcessor("barz-deesser", DeEsserProcessor);
registerProcessor("barz-ducker", DuckerProcessor);
registerProcessor("barz-limiter", LimiterProcessor);
