import { getAudioContext, resumeAudioContext } from "@/shared/audio/audio-context";
import {
  CHIRP_COUNT,
  CHIRP_SPACING_MS,
  chirpTrain,
  detectDelays,
  summarize,
  type CalibrationResult,
} from "../lib/calibration";
import { VoiceMonitor } from "./voice-monitor";
import {
  beatAnchorMs,
  clipToWindow,
  joinChunks,
  peakOf,
  pickChannel,
  rmsOf,
  toDbfs,
  type CapturedFrames,
  type FrameWindow,
} from "../lib/capture-math";
import { planCues, renderCues, type Grid } from "../lib/cues";

const MS_PER_SECOND = 1000;
const START_LEAD_SECONDS = 0.15;
const CALIBRATION_TAIL_SECONDS = 0.6;
const GAIN_RAMP_SECONDS = 0.02;
// 85 ms at 48 kHz: longer than a meter's 60 ms frame, so no peak falls between two readings.
const METER_WINDOW_SAMPLES = 4096;

// A same-origin file (client/public): the production CSP refuses worklet modules from blob: URLs.
const CAPTURE_PROCESSOR_URL = `${import.meta.env.BASE_URL}capture-processor.js`;

const loaded = new WeakSet<BaseAudioContext>();

async function loadProcessor(context: AudioContext): Promise<void> {
  if (loaded.has(context)) {
    return;
  }
  await context.audioWorklet.addModule(CAPTURE_PROCESSOR_URL);
  loaded.add(context);
}

function isCaptureMessage(value: unknown): value is CapturedFrames {
  return (
    typeof value === "object" &&
    value !== null &&
    "frame" in value &&
    "channels" in value &&
    Array.isArray(value.channels)
  );
}

// The browser's voice-call processing.
export interface VoiceProcessing {
  readonly echo_cancellation: boolean;
  readonly noise_suppression: boolean;
  readonly auto_gain_control: boolean;
}

export interface MicSettings extends VoiceProcessing {
  readonly channel_count: number;
}

export interface RecordingPlan {
  // The beat's length, or null for an a cappella take; the studio's transport plays the beat.
  readonly beatSeconds: number | null;
  readonly grid: Grid | null;
  readonly startMs: number;
  readonly countInMeasures: number;
  readonly click: boolean;
  // Punch in and out: only the audio captured between these beat times is kept; null keeps it all.
  readonly keepMs: { readonly from: number; readonly to: number } | null;
  // Beat times the click repeats between, with the transport's own loop; null plays it through.
  readonly loopMs: { readonly from: number; readonly to: number } | null;
}

export interface RecordingStart {
  readonly beatStartFrame: number;
  // Context time of the first captured sample's schedule, and the count-in before the beat.
  readonly captureAt: number;
  readonly countInSeconds: number;
}

export interface CapturedTake {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly beatAnchorMs: number;
}

// What the artist hears in the headphones; none of it reaches the capture.
export interface HeadphoneMix {
  readonly clickGain: number;
  // Hearing yourself: 0 is off.
  readonly voiceGain: number;
  readonly reverbGain: number;
}

// One open microphone on the shared context: meter, capture and calibration all read it.
export class Microphone {
  readonly context: AudioContext;
  readonly stream: MediaStream;
  readonly settings: MicSettings;
  readonly label: string;
  private readonly source: MediaStreamAudioSourceNode;
  // First in the chain: the meter, the capture and the monitor all come after it.
  private readonly input: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly node: AudioWorkletNode;
  private readonly sink: GainNode;
  private chunks: Float32Array[][] = [];
  private firstFrame: number | null = null;
  private keep: FrameWindow | null = null;
  private onChunk: ((chunk: Float32Array) => void) | null = null;
  private playing: AudioBufferSourceNode[] = [];
  private readonly clicks: GainNode;
  private readonly monitor: VoiceMonitor;

  private constructor(
    context: AudioContext,
    stream: MediaStream,
    node: AudioWorkletNode,
    inputGain: number,
  ) {
    this.context = context;
    this.stream = stream;
    this.node = node;
    const track = stream.getAudioTracks()[0];
    const applied = track?.getSettings() ?? {};
    this.label = track?.label ?? "";
    this.settings = {
      echo_cancellation: applied.echoCancellation === true,
      noise_suppression: applied.noiseSuppression === true,
      auto_gain_control: applied.autoGainControl === true,
      channel_count: applied.channelCount ?? 1,
    };
    this.source = context.createMediaStreamSource(stream);
    this.input = context.createGain();
    this.input.gain.value = inputGain;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = METER_WINDOW_SAMPLES;
    this.sink = context.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.input);
    this.input.connect(this.analyser);
    this.input.connect(node);
    node.connect(this.sink).connect(context.destination);
    this.clicks = context.createGain();
    this.clicks.connect(context.destination);
    this.monitor = new VoiceMonitor(context, this.input);
    node.port.onmessage = (event: MessageEvent) => {
      this.receive(event.data);
    };
  }

  // The chosen device exactly, with the browser's voice-call processing only where it is asked for.
  static async open(
    deviceId: string | null,
    processing: VoiceProcessing,
    inputGain: number,
  ): Promise<Microphone> {
    const context = await resumeAudioContext();
    await loadProcessor(context);
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: processing.echo_cancellation,
        noiseSuppression: processing.noise_suppression,
        autoGainControl: processing.auto_gain_control,
        channelCount: { ideal: 1 },
        ...(deviceId === null ? {} : { deviceId: { exact: deviceId } }),
      },
    });
    return new Microphone(
      context,
      stream,
      new AudioWorkletNode(context, "barz-capture", { numberOfOutputs: 1 }),
      inputGain,
    );
  }

  private receive(data: unknown) {
    if (!isCaptureMessage(data)) {
      return;
    }
    const kept = this.keep === null ? data : clipToWindow(data, this.keep);
    if (kept === null) {
      return;
    }
    this.firstFrame ??= kept.frame;
    this.chunks.push(kept.channels);
    const [left, right] = kept.channels;
    if (left !== undefined) {
      this.onChunk?.(right === undefined ? left : pickChannel(left, right));
    }
  }

  level(): { peakDbfs: number; rmsDbfs: number } {
    const samples = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(samples);
    return { peakDbfs: toDbfs(peakOf(samples)), rmsDbfs: toDbfs(rmsOf(samples)) };
  }

  private startCapture(
    onChunk: ((chunk: Float32Array) => void) | null,
    keep: FrameWindow | null = null,
  ) {
    this.keep = keep;
    this.chunks = [];
    this.firstFrame = null;
    this.onChunk = onChunk;
    this.node.port.postMessage("start");
  }

  private stopCapture(): Float32Array {
    this.node.port.postMessage("stop");
    for (const source of this.playing) {
      source.stop();
    }
    this.playing = [];
    const left = joinChunks(this.chunks.map((channels) => channels[0] ?? new Float32Array(0)));
    const rightChunks = this.chunks.map((channels) => channels[1]);
    if (
      rightChunks.every((chunk): chunk is Float32Array => chunk !== undefined) &&
      rightChunks.length > 0
    ) {
      return pickChannel(left, joinChunks(rightChunks));
    }
    return left;
  }

  private play(buffer: AudioBuffer, at: number, output: AudioNode): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(output);
    source.start(at);
    this.playing.push(source);
    return source;
  }

  // Changes the recording too. A short ramp keeps a turn of the knob from clicking.
  setInputGain(gain: number): void {
    const now = this.context.currentTime;
    this.input.gain.setValueAtTime(this.input.gain.value, now);
    this.input.gain.linearRampToValueAtTime(gain, now + GAIN_RAMP_SECONDS);
  }

  setHeadphones(mix: HeadphoneMix): void {
    this.clicks.gain.value = mix.clickGain;
    this.monitor.set(mix.voiceGain, mix.reverbGain);
  }

  // Count-in and click share one buffer started on the context clock; `startBeatAt` starts the
  // beat on that same clock when the count-in ends, so beat, cues and capture stay sample-locked.
  record(
    plan: RecordingPlan,
    onChunk: (chunk: Float32Array) => void,
    startBeatAt: (contextTime: number) => void,
  ): RecordingStart {
    const rate = this.context.sampleRate;
    const at = this.context.currentTime + START_LEAD_SECONDS;
    let countInSeconds = 0;
    if (plan.beatSeconds !== null && plan.grid !== null) {
      const cues = planCues(plan.grid, plan.startMs, plan.countInMeasures, plan.click);
      countInSeconds = cues.countInMs / MS_PER_SECOND;
      const length = Math.ceil((countInSeconds + plan.beatSeconds) * rate);
      const cueBuffer = this.context.createBuffer(1, Math.max(1, length), rate);
      renderCues(cueBuffer.getChannelData(0), rate, cues);
      const cueSource = this.play(cueBuffer, at, this.clicks);
      if (plan.loopMs !== null) {
        cueSource.loop = true;
        cueSource.loopStart = countInSeconds + (plan.loopMs.from - plan.startMs) / MS_PER_SECOND;
        cueSource.loopEnd = countInSeconds + (plan.loopMs.to - plan.startMs) / MS_PER_SECOND;
      }
    }
    if (plan.beatSeconds !== null) {
      startBeatAt(at + countInSeconds);
    }
    const beatStartFrame = Math.round((at + countInSeconds) * rate);
    const frameAt = (beatMs: number) =>
      beatStartFrame + Math.round(((beatMs - plan.startMs) / MS_PER_SECOND) * rate);
    this.startCapture(
      onChunk,
      plan.keepMs === null
        ? null
        : { from: frameAt(plan.keepMs.from), to: frameAt(plan.keepMs.to) },
    );
    return {
      beatStartFrame,
      captureAt: at,
      countInSeconds,
    };
  }

  finish(plan: RecordingPlan, beatStartFrame: number): CapturedTake {
    const samples = this.stopCapture();
    const rate = this.context.sampleRate;
    const anchor =
      plan.beatSeconds === null || this.firstFrame === null
        ? 0
        : beatAnchorMs({
            firstCaptureFrame: this.firstFrame,
            beatStartFrame,
            beatStartMs: plan.startMs,
            sampleRate: rate,
          });
    return { samples, sampleRate: rate, beatAnchorMs: anchor };
  }

  discard(): void {
    this.stopCapture();
  }

  // Plays a chirp train through the output and finds each chirp coming back through the mic.
  async calibrate(): Promise<CalibrationResult> {
    const rate = this.context.sampleRate;
    const train = chirpTrain(rate);
    const buffer = this.context.createBuffer(1, train.length, rate);
    buffer.getChannelData(0).set(train);
    const at = this.context.currentTime + START_LEAD_SECONDS;
    this.startCapture(null);
    this.play(buffer, at, this.context.destination);
    const seconds =
      START_LEAD_SECONDS +
      (CHIRP_COUNT * CHIRP_SPACING_MS) / MS_PER_SECOND +
      CALIBRATION_TAIL_SECONDS;
    await new Promise((resolve) => {
      window.setTimeout(resolve, seconds * MS_PER_SECOND);
    });
    const firstFrame = this.firstFrame ?? 0;
    const recorded = this.stopCapture();
    return summarize(detectDelays(recorded, rate, Math.round(at * rate) - firstFrame));
  }

  close(): void {
    this.node.port.postMessage("stop");
    // First, while its own connections are still there to undo.
    this.monitor.close();
    this.source.disconnect();
    this.input.disconnect();
    this.clicks.disconnect();
    this.node.disconnect();
    this.sink.disconnect();
    for (const track of this.stream.getTracks()) {
      track.stop();
    }
  }
}

export function contextLatency(): { base: number; output: number | undefined } {
  const context = getAudioContext();
  return {
    base: context.baseLatency,
    output: "outputLatency" in context ? context.outputLatency : undefined,
  };
}
