const MS_PER_SECOND = 1000;
const QUIET_CHANNEL_DB = 30;
const ESTIMATE_FALLBACK_MS = 20;
const SILENCE_DBFS = -120;

// The beat time of the first captured sample, from frame numbers on the one context clock.
export function beatAnchorMs(input: {
  firstCaptureFrame: number;
  beatStartFrame: number;
  beatStartMs: number;
  sampleRate: number;
}): number {
  return Math.round(
    input.beatStartMs +
      ((input.firstCaptureFrame - input.beatStartFrame) / input.sampleRate) * MS_PER_SECOND,
  );
}

export interface CapturedFrames {
  readonly frame: number;
  readonly channels: Float32Array[];
}

// Context frames: `from` is the first one kept, `to` the first one after them.
export interface FrameWindow {
  readonly from: number;
  readonly to: number;
}

// The part of a captured block inside the window, or null when none of it is.
export function clipToWindow(block: CapturedFrames, window: FrameWindow): CapturedFrames | null {
  const length = block.channels[0]?.length ?? 0;
  const start = Math.max(0, window.from - block.frame);
  const end = Math.min(length, window.to - block.frame);
  if (start >= end) {
    return null;
  }
  return start === 0 && end === length
    ? block
    : {
        frame: block.frame + start,
        channels: block.channels.map((channel) => channel.slice(start, end)),
      };
}

// Output latency is reported, input latency is not: twice the output plus the base latency.
export function estimateLatencyMs(baseLatency: number, outputLatency: number | undefined): number {
  return outputLatency === undefined || outputLatency <= 0
    ? Math.round(baseLatency * MS_PER_SECOND) + ESTIMATE_FALLBACK_MS
    : Math.round(2 * outputLatency * MS_PER_SECOND + baseLatency * MS_PER_SECOND);
}

export function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

export function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
  }
  return peak;
}

export function toDbfs(level: number): number {
  return level <= 0 ? SILENCE_DBFS : 20 * Math.log10(level);
}

// An interface input recorded as stereo has one dead side: keep the louder one; else average.
export function pickChannel(left: Float32Array, right: Float32Array): Float32Array {
  const leftDb = toDbfs(rmsOf(left));
  const rightDb = toDbfs(rmsOf(right));
  if (leftDb - rightDb > QUIET_CHANNEL_DB) return left;
  if (rightDb - leftDb > QUIET_CHANNEL_DB) return right;
  const mixed = new Float32Array(left.length);
  for (let index = 0; index < left.length; index += 1) {
    mixed[index] = ((left[index] ?? 0) + (right[index] ?? 0)) / 2;
  }
  return mixed;
}

export function joinChunks(chunks: readonly Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const joined = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}

export function browserFamily(userAgent: string): string {
  if (userAgent.includes("Edg/")) return "edge";
  if (userAgent.includes("Firefox/")) return "firefox";
  if (userAgent.includes("Chrome/")) return "chrome";
  if (userAgent.includes("Safari/")) return "safari";
  return "other";
}

const BLUETOOTH = /bluetooth|airpods|hands-free|headset/iu;
const USB = /usb/iu;

export function inputKind(label: string): "builtin" | "usb" | "bluetooth" | "unknown" {
  if (label === "") return "unknown";
  if (BLUETOOTH.test(label)) return "bluetooth";
  if (USB.test(label)) return "usb";
  return "builtin";
}

export function isWirelessLabel(label: string): boolean {
  return BLUETOOTH.test(label);
}
