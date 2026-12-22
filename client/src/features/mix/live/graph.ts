import {
  browserMakeupDb,
  dbToGain,
  reverbImpulse,
  saturationCurve,
  type ReverbShape,
} from "./dsp-math";
import type { Dynamics, LiveMixParams, LiveTrackParams } from "./live-params";
import { DISPOSE_MESSAGE, PROCESSOR, limiterLatencySeconds } from "./worklets";

const TIME_CONSTANT_SECONDS = 0.015;
// Browsers' DynamicsCompressorNode delays its output by a fixed 6 ms pre-delay (Chromium, WebKit
// and Gecko share that kernel). Dry paths around compressors get the same delay so blends don't
// comb-filter and timing doesn't move when a stage is switched.
const COMPRESSOR_LATENCY_SECONDS = 0.006;
const CHAIN_COMPRESSORS = 3;
const MAX_RATIO = 20;
const DB_PER_DECADE = 20;
const BUTTERWORTH_Q = Math.SQRT1_2;
const BUTTERWORTH_4TH_Q = [0.5412, 1.3066] as const;
const HUM_HARMONICS = [1, 2, 3, 4] as const;
const HUM_Q = 30;
const EQ_BELLS = 3;
const TONE_Q = 0.7;
const PARALLEL_RATIO = 10;
const PARALLEL_ATTACK_SECONDS = 0.001;
const PARALLEL_RELEASE_SECONDS = 0.1;
const LEVELER_KNEE_DB = 6;
const DOUBLE_VOICES = [
  { pan: -1, delaySeconds: 0.011, depthSeconds: 0.0012, rateHz: 0.31 },
  { pan: 1, delaySeconds: 0.017, depthSeconds: 0.0015, rateHz: 0.43 },
] as const;
const DOUBLE_HIGH_PASS_HZ = 150;
const DOUBLE_VOICE_GAIN = 0.5;
const RETURN_HIGH_PASS_HZ = 300;
const MAX_PREDELAY_SECONDS = 0.1;
const MAX_DELAY_SECONDS = 2;
const WIDE_DELAY_SECONDS = 0.015;
const GLUE_RATIO = 2;
const GLUE_KNEE_DB = 3;
const GLUE_ATTACK_SECONDS = 0.01;
const GLUE_RELEASE_SECONDS = 0.12;
const DUCK_KEY_THRESHOLD_DB = -40;
const TILT_HZ = 1000;
const LOW_SHELF_HZ = 100;
const AIR_SHELF_HZ = 10_000;

// Low-pass and high-pass biquads take their Q in dB in Web Audio, not as a plain ratio.
function resonanceDb(q: number): number {
  return DB_PER_DECADE * Math.log10(q);
}

export function glide(param: AudioParam, value: number, context: BaseAudioContext): void {
  param.setTargetAtTime(value, context.currentTime, TIME_CONSTANT_SECONDS);
}

function workletParam(node: AudioWorkletNode, name: string): AudioParam {
  const param = node.parameters.get(name);
  if (param === undefined) {
    throw new Error(`The live processor has no "${name}" parameter; reload the page.`);
  }
  return param;
}

// Every chain's fixed latency: its compressors (peak, leveler, parallel), then the limiter's
// lookahead. The vocal bus adds the glue compressor's.
export function vocalLatencySeconds(sampleRate: number): number {
  return CHAIN_COMPRESSORS * COMPRESSOR_LATENCY_SECONDS + limiterLatencySeconds(sampleRate);
}

// From a source's start to the live mix's output: the chain, the glue, then the mix limiter.
export function mixLatencySeconds(sampleRate: number): number {
  return (
    vocalLatencySeconds(sampleRate) + COMPRESSOR_LATENCY_SECONDS + limiterLatencySeconds(sampleRate)
  );
}

class Owner {
  private readonly nodes: AudioNode[] = [];
  private readonly oscillators: OscillatorNode[] = [];
  private readonly worklets: AudioWorkletNode[] = [];

  readonly context: BaseAudioContext;

  constructor(context: BaseAudioContext) {
    this.context = context;
  }

  own<Node extends AudioNode>(node: Node): Node {
    this.nodes.push(node);
    if (node instanceof OscillatorNode) {
      this.oscillators.push(node);
    }
    if (node instanceof AudioWorkletNode) {
      this.worklets.push(node);
    }
    return node;
  }

  gain(value = 1, options: Omit<GainOptions, "gain"> = {}): GainNode {
    return this.own(new GainNode(this.context, { ...options, gain: value }));
  }

  filter(type: BiquadFilterType, frequency: number, q = BUTTERWORTH_Q): BiquadFilterNode {
    const linear = type === "peaking" || type === "bandpass" || type === "notch";
    return this.own(
      new BiquadFilterNode(this.context, { type, frequency, Q: linear ? q : resonanceDb(q) }),
    );
  }

  delay(seconds: number, maxDelayTime = 1): DelayNode {
    return this.own(new DelayNode(this.context, { delayTime: seconds, maxDelayTime }));
  }

  worklet(name: string, options: AudioWorkletNodeOptions = {}): AudioWorkletNode {
    return this.own(new AudioWorkletNode(this.context, name, options));
  }

  glide(param: AudioParam, value: number): void {
    glide(param, value, this.context);
  }

  dispose(): void {
    for (const oscillator of this.oscillators) {
      oscillator.stop();
    }
    for (const worklet of this.worklets) {
      worklet.port.postMessage(DISPOSE_MESSAGE);
    }
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}

function series(nodes: readonly AudioNode[]): { input: AudioNode; output: AudioNode } {
  const [first] = nodes;
  const last = nodes.at(-1);
  if (first === undefined || last === undefined) {
    throw new Error("A live stage needs at least one node.");
  }
  nodes.slice(1).forEach((node, index) => nodes[index]?.connect(node));
  return { input: first, output: last };
}

// A stage that crossfades between its processed path and a dry path, so bypass is click-free and
// never rebuilds the graph.
class Switch {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly wet: GainNode;
  private readonly dry: GainNode;

  private readonly owner: Owner;

  constructor(owner: Owner, path: { input: AudioNode; output: AudioNode }, dryDelaySeconds = 0) {
    this.owner = owner;
    this.input = owner.gain();
    this.output = owner.gain();
    this.wet = owner.gain(0);
    this.dry = owner.gain(1);
    this.input.connect(path.input);
    path.output.connect(this.wet).connect(this.output);
    if (dryDelaySeconds > 0) {
      this.input.connect(owner.delay(dryDelaySeconds)).connect(this.dry);
    } else {
      this.input.connect(this.dry);
    }
    this.dry.connect(this.output);
  }

  set(active: boolean): void {
    this.owner.glide(this.wet.gain, active ? 1 : 0);
    this.owner.glide(this.dry.gain, active ? 0 : 1);
  }
}

function setDynamics(owner: Owner, node: DynamicsCompressorNode, dynamics: Dynamics): void {
  owner.glide(node.threshold, dynamics.thresholdDb);
  owner.glide(node.ratio, Math.min(MAX_RATIO, dynamics.ratio));
  owner.glide(node.attack, dynamics.attackSeconds);
  owner.glide(node.release, dynamics.releaseSeconds);
}

// One vocal track's chain in spec §6.1 order (mono until the doubler), then fader, pan and the
// post-fader sends. Denoise, plosive, breath, the rider and the multiband compressor pass through here.
export class TrackChain {
  readonly input: GainNode;
  readonly output: StereoPannerNode;
  readonly key: GainNode;
  readonly reverbSend: GainNode;
  readonly delaySend: GainNode;
  private readonly owner: Owner;
  private readonly inputGain: GainNode;
  private readonly hum: Switch;
  private readonly humFilters: BiquadFilterNode[];
  private readonly highPass: Switch;
  private readonly highPassFilters: BiquadFilterNode[];
  private readonly gate: Switch;
  private readonly gateNode: AudioWorkletNode;
  private readonly eq: Switch;
  private readonly bells: BiquadFilterNode[];
  private readonly compressor: Switch;
  private readonly peak: DynamicsCompressorNode;
  private readonly leveler: DynamicsCompressorNode;
  private readonly makeup: GainNode;
  private readonly parallel: Switch;
  private readonly parallelCompressor: DynamicsCompressorNode;
  private readonly blend: GainNode;
  private readonly tone: Switch;
  private readonly warmth: BiquadFilterNode;
  private readonly presence: BiquadFilterNode;
  private readonly air: BiquadFilterNode;
  private readonly deEss: Switch;
  private readonly deEsser: AudioWorkletNode;
  private readonly color: Switch;
  private readonly colorFilters: BiquadFilterNode[];
  private readonly saturation: Switch;
  private readonly shaper: WaveShaperNode;
  private readonly saturationDry: GainNode;
  private readonly saturationWet: GainNode;
  private curveKey = "";
  private readonly voices: GainNode[];
  private readonly limiter: AudioWorkletNode;
  private readonly fader: GainNode;

  constructor(context: BaseAudioContext) {
    const owner = new Owner(context);
    this.owner = owner;
    this.input = owner.gain(1, {
      channelCount: 1,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });
    this.inputGain = owner.gain();

    this.humFilters = HUM_HARMONICS.map(() => owner.filter("peaking", 50, HUM_Q));
    this.hum = new Switch(owner, series(this.humFilters));
    this.highPassFilters = BUTTERWORTH_4TH_Q.map((q) => owner.filter("highpass", 80, q));
    this.highPass = new Switch(owner, series(this.highPassFilters));
    this.gateNode = owner.worklet(PROCESSOR.gate);
    this.gate = new Switch(owner, series([this.gateNode]));
    this.bells = Array.from({ length: EQ_BELLS }, () => owner.filter("peaking", 1000, 1));
    this.eq = new Switch(owner, series(this.bells));

    this.peak = owner.own(new DynamicsCompressorNode(context, { knee: 0 }));
    this.leveler = owner.own(new DynamicsCompressorNode(context, { knee: LEVELER_KNEE_DB }));
    this.makeup = owner.gain();
    this.compressor = new Switch(
      owner,
      series([this.peak, this.leveler, this.makeup]),
      2 * COMPRESSOR_LATENCY_SECONDS,
    );

    this.parallelCompressor = owner.own(
      new DynamicsCompressorNode(context, {
        ratio: PARALLEL_RATIO,
        attack: PARALLEL_ATTACK_SECONDS,
        release: PARALLEL_RELEASE_SECONDS,
        knee: 0,
      }),
    );
    this.blend = owner.gain(0);
    const parallelIn = owner.gain();
    const parallelOut = owner.gain();
    parallelIn.connect(owner.delay(COMPRESSOR_LATENCY_SECONDS)).connect(parallelOut);
    parallelIn.connect(this.parallelCompressor).connect(this.blend).connect(parallelOut);
    this.parallel = new Switch(
      owner,
      { input: parallelIn, output: parallelOut },
      COMPRESSOR_LATENCY_SECONDS,
    );

    this.warmth = owner.filter("peaking", 200, TONE_Q);
    this.presence = owner.filter("peaking", 4500, TONE_Q);
    this.air = owner.filter("highshelf", 10_000);
    this.tone = new Switch(owner, series([this.warmth, this.presence, this.air]));
    this.deEsser = owner.worklet(PROCESSOR.deEsser);
    this.deEss = new Switch(owner, series([this.deEsser]));
    this.colorFilters = [owner.filter("lowpass", 20_000), owner.filter("lowpass", 20_000)];
    this.color = new Switch(owner, series(this.colorFilters));

    this.shaper = owner.own(new WaveShaperNode(context, { oversample: "4x" }));
    this.saturationDry = owner.gain(1);
    this.saturationWet = owner.gain(0);
    const saturationIn = owner.gain();
    const saturationOut = owner.gain();
    saturationIn.connect(this.saturationDry).connect(saturationOut);
    saturationIn.connect(this.shaper).connect(this.saturationWet).connect(saturationOut);
    this.saturation = new Switch(owner, { input: saturationIn, output: saturationOut });

    const doubleOut = owner.gain();
    this.voices = DOUBLE_VOICES.map((voice) => {
      const line = owner.delay(voice.delaySeconds, voice.delaySeconds * 2);
      const lfo = owner.own(new OscillatorNode(context, { frequency: voice.rateHz }));
      lfo.connect(owner.gain(voice.depthSeconds)).connect(line.delayTime);
      lfo.start();
      const level = owner.gain(0);
      this.saturation.output
        .connect(line)
        .connect(owner.filter("highpass", DOUBLE_HIGH_PASS_HZ))
        .connect(owner.own(new StereoPannerNode(context, { pan: voice.pan })))
        .connect(level)
        .connect(doubleOut);
      return level;
    });
    this.saturation.output.connect(doubleOut);

    this.limiter = owner.worklet(PROCESSOR.limiter, {
      channelCount: 2,
      channelCountMode: "explicit",
      outputChannelCount: [2],
    });
    this.fader = owner.gain(0);
    this.output = owner.own(new StereoPannerNode(context));
    this.key = owner.gain(0);
    this.reverbSend = owner.gain(0);
    this.delaySend = owner.gain(0);

    series([this.input, this.inputGain, this.hum.input]);
    const stages = [
      this.hum,
      this.highPass,
      this.gate,
      this.eq,
      this.compressor,
      this.parallel,
      this.tone,
      this.deEss,
      this.color,
      this.saturation,
    ];
    stages.slice(1).forEach((stage, index) => stages[index]?.output.connect(stage.input));
    doubleOut.connect(this.limiter).connect(this.fader).connect(this.output);
    this.fader.connect(this.key);
    this.output.connect(this.reverbSend);
    this.output.connect(this.delaySend);
  }

  // Post-fader, for the strip's meter.
  get meter(): AudioNode {
    return this.fader;
  }

  apply(params: LiveTrackParams): void {
    const owner = this.owner;
    owner.glide(this.inputGain.gain, dbToGain(params.inputGainDb));

    this.hum.set(params.hum.active);
    this.humFilters.forEach((filter, index) => {
      owner.glide(filter.frequency, params.hum.fundamentalHz * (HUM_HARMONICS[index] ?? 1));
      owner.glide(filter.gain, params.hum.depthDb);
    });
    this.highPass.set(params.highPass.active);
    for (const filter of this.highPassFilters) {
      owner.glide(filter.frequency, params.highPass.cutoffHz);
    }
    this.gate.set(params.gate.active);
    owner.glide(workletParam(this.gateNode, "threshold_db"), params.gate.thresholdDb);
    owner.glide(workletParam(this.gateNode, "ratio"), params.gate.ratio);

    this.eq.set(params.eqCorrective.active);
    this.bells.forEach((filter, index) => {
      const bell = params.eqCorrective.bells[index];
      owner.glide(filter.frequency, bell?.freq_hz ?? 1000);
      owner.glide(filter.gain, bell?.gain_db ?? 0);
      owner.glide(filter.Q, bell?.q ?? 1);
    });

    this.compressor.set(params.compressor.active);
    setDynamics(owner, this.peak, params.compressor.peak);
    setDynamics(owner, this.leveler, params.compressor.leveler);
    const { peak, leveler, makeupDb } = params.compressor;
    const added =
      browserMakeupDb(peak.thresholdDb, peak.ratio, 0) +
      browserMakeupDb(leveler.thresholdDb, leveler.ratio, LEVELER_KNEE_DB);
    owner.glide(this.makeup.gain, dbToGain(makeupDb - added));
    this.parallel.set(params.parallel.active);
    owner.glide(this.parallelCompressor.threshold, params.parallel.thresholdDb);
    owner.glide(
      this.blend.gain,
      dbToGain(
        params.parallel.blendDb - browserMakeupDb(params.parallel.thresholdDb, PARALLEL_RATIO, 0),
      ),
    );

    const tone = params.eqTone;
    this.tone.set(tone.active);
    owner.glide(this.warmth.frequency, tone.warmthHz);
    owner.glide(this.warmth.gain, tone.warmthDb);
    owner.glide(this.presence.frequency, tone.presenceHz);
    owner.glide(this.presence.gain, tone.presenceDb);
    owner.glide(this.air.frequency, tone.airHz);
    owner.glide(this.air.gain, tone.airDb);

    const deEss = params.deEss;
    this.deEss.set(deEss.active);
    owner.glide(workletParam(this.deEsser, "low_hz"), deEss.lowHz);
    owner.glide(workletParam(this.deEsser, "high_hz"), deEss.highHz);
    owner.glide(workletParam(this.deEsser, "threshold_rel_db"), deEss.thresholdRelDb);
    owner.glide(workletParam(this.deEsser, "ratio"), deEss.ratio);
    owner.glide(workletParam(this.deEsser, "depth_db"), deEss.depthDb);

    this.color.set(params.color.active);
    for (const filter of this.colorFilters) {
      owner.glide(filter.frequency, params.color.lowPassHz);
    }

    const saturation = params.saturation;
    this.saturation.set(saturation.active);
    const curveKey = `${String(saturation.driveDb)}:${String(saturation.bias)}`;
    if (curveKey !== this.curveKey) {
      this.curveKey = curveKey;
      this.shaper.curve = saturationCurve(saturation.driveDb, saturation.bias);
    }
    owner.glide(this.saturationDry.gain, 1 - saturation.mix);
    owner.glide(this.saturationWet.gain, saturation.mix);

    const voiceLevel = params.double.active ? params.double.amount * DOUBLE_VOICE_GAIN : 0;
    for (const voice of this.voices) {
      owner.glide(voice.gain, voiceLevel);
    }
    owner.glide(workletParam(this.limiter, "ceiling_db"), params.ceilingDb);

    owner.glide(this.fader.gain, params.audible ? dbToGain(params.faderDb) : 0);
    owner.glide(this.output.pan, params.pan);
    owner.glide(this.reverbSend.gain, dbToGain(params.reverbSendDb));
    owner.glide(this.delaySend.gain, dbToGain(params.delaySendDb));
    owner.glide(this.key.gain, params.isMain && params.audible ? 1 : 0);
  }

  dispose(): void {
    this.owner.dispose();
  }
}

// Mid/side width: L' = M + kS and R' = M − kS, with M = (L + R)/2 and S = (L − R)/2.
function widthStage(owner: Owner): { input: AudioNode; output: AudioNode; side: GainNode } {
  const context = owner.context;
  const mono = { channelCount: 1, channelCountMode: "explicit" } as const;
  const splitter = owner.own(new ChannelSplitterNode(context, { numberOfOutputs: 2 }));
  const merger = owner.own(new ChannelMergerNode(context, { numberOfInputs: 2 }));
  const mid = owner.gain(0.5, mono);
  const sideIn = owner.gain(0.5, mono);
  const side = owner.gain(1, mono);
  splitter.connect(mid, 0);
  splitter.connect(mid, 1);
  splitter.connect(sideIn, 0);
  splitter.connect(owner.gain(-1, mono), 1).connect(sideIn);
  sideIn.connect(side);
  mid.connect(merger, 0, 0);
  mid.connect(merger, 0, 1);
  side.connect(merger, 0, 0);
  side.connect(owner.gain(-1, mono)).connect(merger, 0, 1);
  return { input: splitter, output: merger, side };
}

// The song-level graph: beat (latency-matched to the vocal chains, then ducked), vocal bus glue,
// reverb and delay returns, and the master (tilt, low, air, width, limiter).
export class MixGraph {
  readonly beatInput: GainNode;
  readonly vocalBus: GainNode;
  readonly reverbIn: GainNode;
  readonly delayIn: GainNode;
  readonly duckKey: GainNode;
  private readonly owner: Owner;
  private readonly beatDucker: AudioWorkletNode;
  private readonly glue: DynamicsCompressorNode;
  private readonly glueOut: GainNode;
  private readonly predelay: DelayNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbTone: BiquadFilterNode;
  private readonly reverbDucker: AudioWorkletNode;
  private impulseKey = "";
  private readonly delayLine: DelayNode;
  private readonly delayTone: BiquadFilterNode;
  private readonly feedback: GainNode;
  private readonly wideDelay: DelayNode;
  private readonly delayDucker: AudioWorkletNode;
  private readonly tiltLow: BiquadFilterNode;
  private readonly tiltHigh: BiquadFilterNode;
  private readonly low: BiquadFilterNode;
  private readonly air: BiquadFilterNode;
  private readonly side: GainNode;
  private readonly limiter: AudioWorkletNode;

  constructor(context: BaseAudioContext, destination: AudioNode) {
    const owner = new Owner(context);
    this.owner = owner;
    const mixBus = owner.gain();
    const stereo = { outputChannelCount: [2] };

    this.beatInput = owner.gain(0);
    this.duckKey = owner.gain();
    this.beatDucker = owner.worklet(PROCESSOR.ducker, { numberOfInputs: 2, ...stereo });
    this.beatInput
      .connect(owner.delay(vocalLatencySeconds(context.sampleRate) + COMPRESSOR_LATENCY_SECONDS))
      .connect(this.beatDucker, 0, 0);
    this.duckKey.connect(this.beatDucker, 0, 1);
    this.beatDucker.connect(mixBus);

    this.vocalBus = owner.gain();
    this.glue = owner.own(
      new DynamicsCompressorNode(context, {
        ratio: GLUE_RATIO,
        knee: GLUE_KNEE_DB,
        attack: GLUE_ATTACK_SECONDS,
        release: GLUE_RELEASE_SECONDS,
        threshold: 0,
      }),
    );
    this.glueOut = owner.gain();
    this.vocalBus.connect(this.glue).connect(this.glueOut).connect(mixBus);

    this.reverbIn = owner.gain();
    this.predelay = owner.delay(0, MAX_PREDELAY_SECONDS);
    this.convolver = owner.own(new ConvolverNode(context, { disableNormalization: true }));
    this.reverbTone = owner.filter("lowpass", 8000);
    this.reverbIn
      .connect(this.predelay)
      .connect(this.convolver)
      .connect(owner.filter("highpass", RETURN_HIGH_PASS_HZ))
      .connect(this.reverbTone);
    this.reverbDucker = owner.worklet(PROCESSOR.ducker, { numberOfInputs: 2, ...stereo });
    this.reverbTone.connect(this.reverbDucker, 0, 0);
    this.glueOut.connect(this.reverbDucker, 0, 1);
    this.reverbDucker.connect(mixBus);

    this.delayIn = owner.gain();
    const delaySum = owner.gain();
    this.delayLine = owner.delay(0.25, MAX_DELAY_SECONDS);
    this.delayTone = owner.filter("lowpass", 6000);
    this.feedback = owner.gain(0);
    this.delayIn.connect(delaySum).connect(this.delayLine);
    this.delayLine.connect(owner.filter("highpass", RETURN_HIGH_PASS_HZ)).connect(this.delayTone);
    this.delayTone.connect(this.feedback).connect(delaySum);
    const splitter = owner.own(new ChannelSplitterNode(context, { numberOfOutputs: 2 }));
    const merger = owner.own(new ChannelMergerNode(context, { numberOfInputs: 2 }));
    this.wideDelay = owner.delay(0, WIDE_DELAY_SECONDS * 2);
    this.delayTone.connect(splitter);
    splitter.connect(merger, 0, 0);
    splitter.connect(this.wideDelay, 1).connect(merger, 0, 1);
    this.delayDucker = owner.worklet(PROCESSOR.ducker, { numberOfInputs: 2, ...stereo });
    merger.connect(this.delayDucker, 0, 0);
    this.glueOut.connect(this.delayDucker, 0, 1);
    this.delayDucker.connect(mixBus);

    this.tiltLow = owner.filter("lowshelf", TILT_HZ);
    this.tiltHigh = owner.filter("highshelf", TILT_HZ);
    this.low = owner.filter("lowshelf", LOW_SHELF_HZ);
    this.air = owner.filter("highshelf", AIR_SHELF_HZ);
    const width = widthStage(owner);
    this.side = width.side;
    this.limiter = owner.worklet(PROCESSOR.limiter, {
      channelCount: 2,
      channelCountMode: "explicit",
      ...stereo,
    });
    series([mixBus, this.tiltLow, this.tiltHigh, this.low, this.air, width.input]);
    width.output.connect(this.limiter).connect(destination);
  }

  get beatMeter(): AudioNode {
    return this.beatDucker;
  }

  apply(params: LiveMixParams): void {
    const owner = this.owner;
    const { beat, buses, master } = params;
    owner.glide(this.beatInput.gain, beat.audible ? dbToGain(beat.gainDb) : 0);
    owner.glide(workletParam(this.beatDucker, "depth_db"), beat.duckDepthDb);
    owner.glide(workletParam(this.beatDucker, "threshold_db"), DUCK_KEY_THRESHOLD_DB);
    owner.glide(workletParam(this.beatDucker, "presence"), beat.duckMode === "presence" ? 1 : 0);

    owner.glide(this.glue.threshold, buses.glueThresholdDb);
    owner.glide(
      this.glueOut.gain,
      dbToGain(-browserMakeupDb(buses.glueThresholdDb, GLUE_RATIO, GLUE_KNEE_DB)),
    );
    owner.glide(this.predelay.delayTime, buses.reverb.predelaySeconds);
    owner.glide(this.reverbTone.frequency, buses.reverb.toneHz);
    owner.glide(workletParam(this.reverbDucker, "depth_db"), buses.reverb.duckDepthDb);
    owner.glide(workletParam(this.reverbDucker, "threshold_db"), DUCK_KEY_THRESHOLD_DB);
    owner.glide(workletParam(this.reverbDucker, "presence"), 0);
    this.setImpulse(buses.reverb);

    owner.glide(this.delayLine.delayTime, buses.delay.seconds);
    owner.glide(this.feedback.gain, buses.delay.feedback);
    owner.glide(this.delayTone.frequency, buses.delay.toneHz);
    owner.glide(this.wideDelay.delayTime, buses.delay.wide ? WIDE_DELAY_SECONDS : 0);
    owner.glide(workletParam(this.delayDucker, "depth_db"), buses.delay.duckDepthDb);
    owner.glide(workletParam(this.delayDucker, "threshold_db"), DUCK_KEY_THRESHOLD_DB);
    owner.glide(workletParam(this.delayDucker, "presence"), 0);

    const shelf = (db: number) => (master.active ? db : 0);
    owner.glide(this.tiltLow.gain, shelf(-master.tiltDb / 2));
    owner.glide(this.tiltHigh.gain, shelf(master.tiltDb / 2));
    owner.glide(this.low.gain, shelf(master.lowDb));
    owner.glide(this.air.gain, shelf(master.airDb));
    owner.glide(this.side.gain, master.sideGain);
    owner.glide(workletParam(this.limiter, "ceiling_db"), master.ceilingDb);
  }

  private setImpulse(shape: ReverbShape): void {
    const key = `${shape.type}:${String(shape.size)}:${String(shape.damping)}`;
    if (key === this.impulseKey) {
      return;
    }
    this.impulseKey = key;
    const context = this.owner.context;
    const channels = reverbImpulse(shape, context.sampleRate);
    const buffer = new AudioBuffer({
      numberOfChannels: channels.length,
      length: channels[0]?.length ?? 1,
      sampleRate: context.sampleRate,
    });
    channels.forEach((data, channel) => {
      buffer.copyToChannel(data, channel);
    });
    this.convolver.buffer = buffer;
  }

  dispose(): void {
    this.owner.dispose();
  }
}
