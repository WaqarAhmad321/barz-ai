import type { bounceWindow, Segment } from "./bounce-plan";

// Decoded at the rate the server keeps its working copies in, whatever the device runs at, so a
// saved edit is not resampled.
export const EDIT_SAMPLE_RATE = 48_000;

export interface ScheduledNode {
  readonly node: AudioBufferSourceNode;
  readonly ends_at: number;
}

interface FadePoint {
  readonly at: number;
  readonly gain: number;
}

function fadePoints(segment: Segment): FadePoint[] {
  return [
    { at: 0, gain: segment.fade_in > 0 ? 0 : segment.gain },
    { at: segment.fade_in, gain: segment.gain },
    { at: segment.length - segment.fade_out, gain: segment.gain },
    { at: segment.length, gain: segment.fade_out > 0 ? 0 : segment.gain },
  ];
}

function gainAt(points: readonly FadePoint[], sample: number): number {
  let previous = points[0] ?? { at: 0, gain: 0 };
  for (const point of points) {
    if (point.at >= sample) {
      const span = point.at - previous.at;
      return span === 0
        ? point.gain
        : previous.gain + ((sample - previous.at) / span) * (point.gain - previous.gain);
    }
    previous = point;
  }
  return previous.gain;
}

// Starts every segment that sounds between two timeline samples, the first of them heard at
// `when`. Playback and the bounce both use it, so what is saved is what was heard.
export function scheduleSegments(
  context: BaseAudioContext,
  destination: AudioNode,
  audio: AudioBuffer,
  segments: readonly Segment[],
  range: { readonly from: number; readonly until: number; readonly when: number },
): ScheduledNode[] {
  const nodes: ScheduledNode[] = [];
  for (const segment of segments) {
    const first = Math.max(range.from, segment.start);
    const last = Math.min(range.until, segment.start + segment.length);
    if (last <= first) {
      continue;
    }
    const at = (sample: number) => range.when + (sample - range.from) / EDIT_SAMPLE_RATE;
    const points = fadePoints(segment);
    const gain = context.createGain();
    gain.gain.setValueAtTime(gainAt(points, first - segment.start), at(first));
    for (const point of points) {
      const sample = segment.start + point.at;
      if (sample > first) {
        gain.gain.linearRampToValueAtTime(point.gain, at(sample));
      }
    }
    const node = context.createBufferSource();
    node.buffer = audio;
    node.connect(gain).connect(destination);
    node.start(
      at(first),
      (segment.source + first - segment.start) / EDIT_SAMPLE_RATE,
      (last - first) / EDIT_SAMPLE_RATE,
    );
    node.addEventListener("ended", () => {
      gain.disconnect();
    });
    nodes.push({ node, ends_at: at(last) });
  }
  return nodes;
}

export async function renderBounce(
  audio: AudioBuffer,
  segments: readonly Segment[],
  window: ReturnType<typeof bounceWindow>,
): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, window.length, EDIT_SAMPLE_RATE);
  scheduleSegments(context, context.destination, audio, segments, {
    from: window.start,
    until: window.start + window.length,
    when: 0,
  });
  return (await context.startRendering()).getChannelData(0);
}
