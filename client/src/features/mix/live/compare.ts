import { clamp } from "./dsp-math";

const DB_PER_POWER_DECADE = 10;
const DB_PER_DECADE = 20;
const GATE_DB = -60;
const WINDOW_SAMPLES = 2048;
// One reading every scheduler tick (50 ms), so the average spans about five seconds.
const AVERAGE_DECAY = 0.99;
const MIN_READINGS = 10;
const MATCH_LIMIT_DB = 30;
const PEAK_CEILING_DB = -1;
// Roughly BS.1770's K-weighting: the low cut and the treble shelf loudness meters use.
const WEIGHT_HIGH_PASS_HZ = 38;
const WEIGHT_SHELF_HZ = 1500;
const WEIGHT_SHELF_DB = 4;

function powerDb(power: number): number {
  return DB_PER_POWER_DECADE * Math.log10(power);
}

export function powerSumDb(levels: readonly (number | null)[]): number | null {
  const power = levels.reduce<number>(
    (sum, level) => sum + (level === null ? 0 : 10 ** (level / DB_PER_POWER_DECADE)),
    0,
  );
  return power === 0 ? null : powerDb(power);
}

export interface LoudnessMatch {
  readonly db: number;
  // The original stops short of the mix's loudness, at the level where its peaks would clip.
  readonly capped: boolean;
}

export function matchGainDb({
  originalDb,
  mixedDb,
  peak,
}: {
  readonly originalDb: number | null;
  readonly mixedDb: number | null;
  readonly peak: number;
}): LoudnessMatch {
  if (originalDb === null || mixedDb === null) {
    return { db: 0, capped: false };
  }
  const headroomDb =
    peak <= 0 ? MATCH_LIMIT_DB : PEAK_CEILING_DB - DB_PER_DECADE * Math.log10(peak);
  const wantedDb = clamp(mixedDb - originalDb, -MATCH_LIMIT_DB, MATCH_LIMIT_DB);
  return { db: Math.min(wantedDb, headroomDb), capped: wantedDb > headroomDb };
}

// A running loudness of whatever a node plays, read a few times a second; quiet moments don't count.
export class LoudnessTap {
  private readonly nodes: readonly AudioNode[];
  private readonly analyser: AnalyserNode;
  private readonly source: AudioNode;
  private readonly samples = new Float32Array(WINDOW_SAMPLES);
  private power = 0;
  private weight = 0;
  private readings = 0;
  private highest = 0;

  constructor(source: AudioNode) {
    const context = source.context;
    const lowCut = new BiquadFilterNode(context, {
      type: "highpass",
      frequency: WEIGHT_HIGH_PASS_HZ,
    });
    const shelf = new BiquadFilterNode(context, {
      type: "highshelf",
      frequency: WEIGHT_SHELF_HZ,
      gain: WEIGHT_SHELF_DB,
    });
    this.analyser = new AnalyserNode(context, { fftSize: WINDOW_SAMPLES });
    this.source = source;
    source.connect(lowCut).connect(shelf).connect(this.analyser);
    this.nodes = [lowCut, shelf, this.analyser];
  }

  measure(): void {
    this.analyser.getFloatTimeDomainData(this.samples);
    const power = this.samples.reduce((sum, sample) => sum + sample * sample, 0) / WINDOW_SAMPLES;
    this.highest = this.samples.reduce(
      (highest, sample) => Math.max(highest, Math.abs(sample)),
      this.highest,
    );
    if (power === 0 || powerDb(power) < GATE_DB) {
      return;
    }
    this.power = this.power * AVERAGE_DECAY + power;
    this.weight = this.weight * AVERAGE_DECAY + 1;
    this.readings += 1;
  }

  loudnessDb(): number | null {
    return this.readings < MIN_READINGS ? null : powerDb(this.power / this.weight);
  }

  // The highest sample heard so far; the weighting filters move it by a decibel or two at most.
  get peak(): number {
    return this.highest;
  }

  dispose(): void {
    this.source.disconnect(this.nodes[0] ?? this.analyser);
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}
