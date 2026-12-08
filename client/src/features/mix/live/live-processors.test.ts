import { beforeAll, describe, expect, it } from "vitest";
import source from "../../../../public/live-processors.js?raw";
import { PROCESSOR, limiterLatencySeconds } from "./worklets";

const RATE = 48_000;
const BLOCK = 128;

interface Processor {
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}
type ProcessorClass = new () => Processor;

const processors = new Map<string, ProcessorClass>();

class FakeWorkletProcessor {
  port: { onmessage: ((event: MessageEvent) => void) | null } = { onmessage: null };
}

function registerProcessor(name: string, processor: ProcessorClass): void {
  processors.set(name, processor);
}

// Runs the worklet file as the browser does, with the worklet scope's globals provided.
beforeAll(() => {
  Object.assign(globalThis, {
    AudioWorkletProcessor: FakeWorkletProcessor,
    registerProcessor,
    sampleRate: RATE,
  });
  globalThis.eval(source);
});

function create(name: string): Processor {
  const Processor = processors.get(name);
  if (Processor === undefined) {
    throw new Error(`${name} was not registered`);
  }
  return new Processor();
}

function run(
  name: string,
  inputs: Float32Array[][],
  params: Record<string, number>,
  outputChannels = 1,
): Float32Array[] {
  const processor = create(name);
  const length = inputs[0]?.[0]?.length ?? 0;
  const output = Array.from({ length: outputChannels }, () => new Float32Array(length));
  const parameters = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, new Float32Array([value])]),
  );
  for (let start = 0; start < length; start += BLOCK) {
    const block = inputs.map((channels) =>
      channels.map((channel) => channel.subarray(start, start + BLOCK)),
    );
    processor.process(
      block,
      [output.map((channel) => channel.subarray(start, start + BLOCK))],
      parameters,
    );
  }
  return output;
}

const dbToGain = (db: number) => 10 ** (db / 20);
const toDb = (ratio: number) => 20 * Math.log10(ratio);

function tones(seconds: number, parts: readonly (readonly [number, number])[]): Float32Array {
  const signal = new Float32Array(Math.round(seconds * RATE));
  for (let index = 0; index < signal.length; index += 1) {
    let value = 0;
    for (const [frequency, amplitude] of parts) {
      value += amplitude * Math.sin((2 * Math.PI * frequency * index) / RATE);
    }
    signal[index] = value;
  }
  return signal;
}

function rms(signal: Float32Array, from: number): number {
  let sum = 0;
  for (let index = from; index < signal.length; index += 1) {
    sum += (signal[index] ?? 0) ** 2;
  }
  return Math.sqrt(sum / (signal.length - from));
}

// The amplitude of one frequency over the last `length` samples (Goertzel).
function amplitudeAt(signal: Float32Array, frequency: number, length = 4800): number {
  const omega = (2 * Math.PI * frequency) / RATE;
  const coefficient = 2 * Math.cos(omega);
  let previous = 0;
  let before = 0;
  for (let index = signal.length - length; index < signal.length; index += 1) {
    const current = (signal[index] ?? 0) + coefficient * previous - before;
    before = previous;
    previous = current;
  }
  const power = previous ** 2 + before ** 2 - coefficient * previous * before;
  return (2 * Math.sqrt(power)) / length;
}

const SETTLED = RATE / 2;

describe("live gate (downward expander)", () => {
  const params = { threshold_db: -40, ratio: 2 };

  it("pulls a signal 20 dB under the threshold down by another 20 dB at ratio 2", () => {
    const input = tones(1, [[440, dbToGain(-60)]]);
    const [output] = run(PROCESSOR.gate, [[input]], params);
    const change = toDb(rms(output ?? input, SETTLED) / rms(input, SETTLED));
    expect(change).toBeGreaterThan(-22);
    expect(change).toBeLessThan(-18);
  });

  it("passes a signal above the threshold unchanged", () => {
    const input = tones(1, [[440, dbToGain(-20)]]);
    const [output] = run(PROCESSOR.gate, [[input]], params);
    expect(toDb(rms(output ?? input, SETTLED) / rms(input, SETTLED))).toBeCloseTo(0, 2);
  });
});

describe("live de-esser (split band)", () => {
  const params = { low_hz: 5000, high_hz: 10_000, threshold_rel_db: -16, ratio: 5, depth_db: 10 };

  it("turns down the sibilant band and leaves the voice band alone", () => {
    const input = tones(1, [
      [1000, 0.1],
      [7000, 0.5],
    ]);
    const [output] = run(PROCESSOR.deEsser, [[input]], params);
    const sibilant = toDb(amplitudeAt(output ?? input, 7000) / amplitudeAt(input, 7000));
    const voice = toDb(amplitudeAt(output ?? input, 1000) / amplitudeAt(input, 1000));
    expect(sibilant).toBeLessThan(-3);
    expect(Math.abs(voice)).toBeLessThan(0.5);
  });

  it("is level-transparent when nothing is sibilant", () => {
    const input = tones(1, [[1000, 0.3]]);
    const [output] = run(PROCESSOR.deEsser, [[input]], params);
    expect(toDb(rms(output ?? input, SETTLED) / rms(input, SETTLED))).toBeCloseTo(0, 1);
  });
});

describe("live ducker", () => {
  const program = tones(1, [
    [100, 0.4],
    [2000, 0.4],
  ]);
  const vocal = tones(1, [[300, 0.3]]);

  it("dips the beat's presence band under an active vocal and keeps the low end", () => {
    const params = { depth_db: 6, threshold_db: -40, presence: 1 };
    const [output] = run(PROCESSOR.ducker, [[program], [vocal]], params);
    const presence = toDb(amplitudeAt(output ?? program, 2000) / amplitudeAt(program, 2000));
    const low = toDb(amplitudeAt(output ?? program, 100) / amplitudeAt(program, 100));
    expect(presence).toBeLessThan(-4);
    expect(presence).toBeGreaterThan(-7);
    expect(Math.abs(low)).toBeLessThan(0.5);
  });

  it("dips everything by the depth in full mode, and nothing without a key", () => {
    const params = { depth_db: 6, threshold_db: -40, presence: 0 };
    const [ducked] = run(PROCESSOR.ducker, [[program], [vocal]], params);
    const [free] = run(PROCESSOR.ducker, [[program], []], params);
    expect(toDb(rms(ducked ?? program, SETTLED) / rms(program, SETTLED))).toBeCloseTo(-6, 1);
    expect(toDb(rms(free ?? program, SETTLED) / rms(program, SETTLED))).toBeCloseTo(0, 3);
  });
});

describe("live limiter", () => {
  const latency = Math.round(limiterLatencySeconds(RATE) * RATE);

  it("never lets a sample past the ceiling", () => {
    const ceiling = dbToGain(-1);
    let seed = 7;
    const noise = new Float32Array(RATE).map(() => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return (seed / 2_147_483_648) * 4 - 2;
    });
    const loud = tones(1, [[220, 1.5]]);
    for (const input of [noise, loud]) {
      const output = run(PROCESSOR.limiter, [[input, input]], { ceiling_db: -1 }, 2);
      for (const channel of output) {
        const peak = channel.reduce((highest, value) => Math.max(highest, Math.abs(value)), 0);
        expect(peak).toBeLessThanOrEqual(ceiling);
      }
    }
  });

  it("delays a signal under the ceiling by its lookahead and leaves it otherwise untouched", () => {
    const input = tones(0.25, [[440, 0.2]]);
    const [output] = run(PROCESSOR.limiter, [[input]], { ceiling_db: -1 });
    for (let index = latency; index < input.length; index += 97) {
      expect(output?.[index]).toBeCloseTo(input[index - latency] ?? 0, 6);
    }
  });
});
