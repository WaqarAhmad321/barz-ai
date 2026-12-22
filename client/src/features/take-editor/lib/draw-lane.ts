import { themeColor } from "@/shared/audio/peaks-drawing";
import { peakBetween, type WaveSummary } from "./wave-summary";
import { pixelAtSeconds, type GridLine, type View } from "./view";

export interface WavePiece {
  readonly start_seconds: number;
  readonly source_seconds: number;
  readonly length_seconds: number;
  readonly gain: number;
  readonly fill: string | null;
  readonly color: string;
}

const LANE_PADDING_PX = 6;
const LINE_COLORS: Record<GridLine["kind"], { token: string; alpha: number }> = {
  bar: { token: "--control", alpha: 0.7 },
  beat: { token: "--line", alpha: 1 },
  step: { token: "--line", alpha: 0.5 },
};

// Draws the visible window of a lane: the pieces in stacking order, each from the audio's real
// peaks, then the grid over them.
export function drawLane(
  canvas: HTMLCanvasElement,
  view: View,
  summary: WaveSummary,
  sampleRate: number,
  pieces: readonly WavePiece[],
  lines: readonly GridLine[],
): void {
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const ratio = window.devicePixelRatio;
  const width = view.width_px;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const middle = height / 2;
  const scale = summary.loudest > 0 ? (middle - LANE_PADDING_PX) / summary.loudest : 0;
  for (const piece of pieces) {
    // Whole pixels: a bar drawn between two of them comes out grey.
    const left = Math.round(pixelAtSeconds(view, piece.start_seconds));
    const right = left + Math.round(piece.length_seconds * view.pixels_per_second);
    const first = Math.max(0, left);
    const last = Math.min(width, right);
    if (last <= first) {
      continue;
    }
    if (piece.fill !== null) {
      context.fillStyle = themeColor(canvas, piece.fill);
      context.fillRect(first, 0, last - first, height);
    }
    context.fillStyle = themeColor(canvas, piece.color);
    const samplesPerPixel = sampleRate / view.pixels_per_second;
    for (let x = first; x < last; x += 1) {
      const from = piece.source_seconds * sampleRate + (x - left) * samplesPerPixel;
      const peak = peakBetween(summary, from, from + samplesPerPixel) * piece.gain * scale;
      const tall = Math.max(0.5, Math.min(middle - 1, peak));
      context.fillRect(x, middle - tall, 1, tall * 2);
    }
  }
  for (const line of lines) {
    const { token, alpha } = LINE_COLORS[line.kind];
    context.globalAlpha = alpha;
    context.fillStyle = themeColor(canvas, token);
    context.fillRect(Math.round(pixelAtSeconds(view, line.seconds)), 0, 1, height);
  }
  context.globalAlpha = 1;
}
