import { getAudioContext, resumeAudioContext } from "@/shared/audio/audio-context";
import {
  CHIRP_COUNT,
  CHIRP_SPACING_MS,
  chirpTrain,
  detectDelays,
  summarize,
  type CalibrationResult,
} from "../lib/calibration";
import { beatAnchorMs, joinChunks, peakOf, pickChannel, rmsOf, toDbfs } from "../lib/capture-math";
import { planCues, renderCues, type Grid } from "../lib/cues";

const MS_PER_SECOND = 1000;
const START_LEAD_SECONDS = 0.15;
const CALIBRATION_TAIL_SECONDS = 0.6;

// The capture processor posts each render quantum with the context frame it starts at. It is a
// Blob module so the app needs no separate worklet build step.
const CAPTURE_PROCESSOR = `
class BarzCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.port.onmessage = (event) => { this.on = event.data === "start"; };
  }
  process(inputs) {
    const input = inputs[0];
    if (this.on && input && input.length > 0) {
      const channels = input.map((channel) => channel.slice());
      this.port.postMessage({ frame: currentFrame, channels }, channels.map((channel) => channel.buffer));
    }
    return true;
  }
}
registerProcessor("barz-capture", BarzCapture);
`;

const loaded = new WeakSet<BaseAudioContext>();

async function loadProcessor(context: AudioContext): Promise<void> {
  if (loaded.has(context)) {
    return;
  }
  const url = URL.createObjectURL(
    new Blob([CAPTURE_PROCESSOR], { type: "application/javascript" }),
  );
  try {
    await context.audioWorklet.addModule(url);
    loaded.add(context);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface CaptureMessage {
  frame: number;
  channels: Float32Array[];
}

function isCaptureMessage(value: unknown): value is CaptureMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "frame" in value &&
    "channels" in value &&
    Array.isArray(value.channels)
  );
}

export interface MicSettings {
  echo_cancellation: boolean;
  noise_suppression: boolean;
  auto_gain_control: boolean;
  channel_count: number;
}

export interface RecordingPlan {
  readonly beat: AudioBuffer | null;
  readonly grid: Grid | null;
  readonly startMs: number;
  readonly countInMeasures: number;
  readonly click: boolean;
  readonly clickGain: number;
  readonly beatGain: number;
}

export interface CapturedTake {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly beatAnchorMs: number;
}

// One open microphone on the shared context: meter, capture and calibration all read it.
export class Microphone {
  readonly context: AudioContext;
  readonly stream: MediaStream;
  readonly settings: MicSettings;
  readonly label: string;
  private readonly source: MediaStreamAudioSourceNode;
  private readonly analyser: AnalyserNode;
  private readonly node: AudioWorkletNode;
  private readonly sink: GainNode;
  private chunks: Float32Array[][] = [];
  private firstFrame: number | null = null;
  private onChunk: ((chunk: Float32Array) => void) | null = null;
  private playing: AudioBufferSourceNode[] = [];

  private constructor(context: AudioContext, stream: MediaStream, node: AudioWorkletNode) {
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
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 2048;
    this.sink = context.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.analyser);
    this.source.connect(node);
    node.connect(this.sink).connect(context.destination);
    node.port.onmessage = (event: MessageEvent) => {
      this.receive(event.data);
    };
  }

  // Raw capture: the browser's voice-call processing off, the chosen device exactly.
  static async open(deviceId: string | null): Promise<Microphone> {
    const context = await resumeAudioContext();
    await loadProcessor(context);
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 1 },
        ...(deviceId === null ? {} : { deviceId: { exact: deviceId } }),
      },
    });
    return new Microphone(
      context,
      stream,
      new AudioWorkletNode(context, "barz-capture", { numberOfOutputs: 1 }),
    );
  }

  private receive(data: unknown) {
    if (!isCaptureMessage(data)) {
      return;
    }
    this.firstFrame ??= data.frame;
    this.chunks.push(data.channels);
    const [left, right] = data.channels;
    if (left !== undefined) {
      this.onChunk?.(right === undefined ? left : pickChannel(left, right));
    }
  }

  level(): { peakDbfs: number; rmsDbfs: number } {
    const samples = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(samples);
    return { peakDbfs: toDbfs(peakOf(samples)), rmsDbfs: toDbfs(rmsOf(samples)) };
  }

  private startCapture(onChunk: ((chunk: Float32Array) => void) | null) {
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

  private play(buffer: AudioBuffer, at: number, offsetSeconds: number, gain: number) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const level = this.context.createGain();
    level.gain.value = gain;
    source.connect(level).connect(this.context.destination);
    source.start(at, offsetSeconds);
    this.playing.push(source);
  }

  // Count-in and click share one buffer started at the same context time as the beat, so the
  // beat, the cues and the capture all sit on one clock.
  record(plan: RecordingPlan, onChunk: (chunk: Float32Array) => void): { beatStartFrame: number } {
    const rate = this.context.sampleRate;
    const at = this.context.currentTime + START_LEAD_SECONDS;
    let countInSeconds = 0;
    if (plan.beat !== null && plan.grid !== null) {
      const cues = planCues(plan.grid, plan.startMs, plan.countInMeasures, plan.click);
      countInSeconds = cues.countInMs / MS_PER_SECOND;
      const length = Math.ceil((countInSeconds + plan.beat.duration) * rate);
      const cueBuffer = this.context.createBuffer(1, Math.max(1, length), rate);
      renderCues(cueBuffer.getChannelData(0), rate, cues);
      this.play(cueBuffer, at, 0, plan.clickGain);
    }
    if (plan.beat !== null) {
      this.play(plan.beat, at + countInSeconds, plan.startMs / MS_PER_SECOND, plan.beatGain);
    }
    this.startCapture(onChunk);
    return { beatStartFrame: Math.round((at + countInSeconds) * rate) };
  }

  finish(plan: RecordingPlan, beatStartFrame: number): CapturedTake {
    const samples = this.stopCapture();
    const rate = this.context.sampleRate;
    const anchor =
      plan.beat === null || this.firstFrame === null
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
    this.play(buffer, at, 0, 1);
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
    this.source.disconnect();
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
