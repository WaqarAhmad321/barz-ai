import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/utils";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { SPECTRUM_LABELS, frequencyToX, smoothLevels, spectrumLevels } from "./spectrum-math";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const REDUCED_FRAME_MS = 1000 / 15;
const COLUMN_PX = 3;
const LEVEL_RANGE = { minDb: -90, maxDb: -10 };
const FALL_PER_FRAME = 0.03;
const FILL_ALPHA = 0.3;
const LABEL_SIZE_PX = 10;
const LABEL_INSET_PX = 4;

interface Palette {
  readonly curve: string;
  readonly grid: string;
  readonly label: string;
  readonly font: string;
}

function readPalette(canvas: HTMLCanvasElement): Palette {
  const style = getComputedStyle(canvas);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    curve: token("--primary"),
    grid: token("--line"),
    label: token("--ink-faint"),
    font: `${String(LABEL_SIZE_PX)}px ${style.fontFamily}`,
  };
}

function draw(canvas: HTMLCanvasElement, levels: Float32Array, palette: Palette): void {
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const ratio = window.devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  context.lineWidth = 1;
  context.font = palette.font;
  for (const label of SPECTRUM_LABELS) {
    const x = Math.round(frequencyToX(label.hz, width)) + 0.5;
    context.strokeStyle = palette.grid;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
    context.fillStyle = palette.label;
    context.fillText(label.text, x + LABEL_INSET_PX, height - LABEL_INSET_PX);
  }
  if (levels.length === 0) {
    return;
  }

  const columnWidth = width / levels.length;
  context.beginPath();
  context.moveTo(0, height);
  levels.forEach((level, column) => {
    context.lineTo((column + 0.5) * columnWidth, height - level * height);
  });
  context.lineTo(width, height);
  context.closePath();
  context.globalAlpha = FILL_ALPHA;
  context.fillStyle = palette.curve;
  context.fill();
  context.globalAlpha = 1;
  context.strokeStyle = palette.curve;
  context.stroke();
}

// The part of an AnalyserNode the view reads, so any analyser (live or rendered playback) fits.
export type SpectrumSource = Pick<AnalyserNode, "frequencyBinCount" | "getFloatFrequencyData"> & {
  readonly context: { readonly sampleRate: number };
};

export interface SpectrumViewProps {
  readonly analyser: SpectrumSource | null;
  readonly playing: boolean;
  readonly className?: string;
}

// A log-frequency spectrum (20 Hz–20 kHz) of any AnalyserNode: the live engine's master or the
// rendered-playback path. It animates only while playing, at 15 fps under reduced motion.
export function SpectrumView({ analyser, playing, className }: SpectrumViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelsRef = useRef(new Float32Array(0));
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const palette = readPalette(canvas);
    if (analyser === null || !playing) {
      draw(canvas, levelsRef.current, palette);
      return;
    }
    const bins = new Float32Array(analyser.frequencyBinCount);
    let frame = 0;
    let lastFrameAt = 0;
    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      if (reducedMotion && time - lastFrameAt < REDUCED_FRAME_MS) {
        return;
      }
      lastFrameAt = time;
      analyser.getFloatFrequencyData(bins);
      const columns = Math.max(1, Math.floor(canvas.clientWidth / COLUMN_PX));
      const next = spectrumLevels(bins, analyser.context.sampleRate, columns, LEVEL_RANGE);
      const previous = levelsRef.current;
      levelsRef.current =
        previous.length === columns ? smoothLevels(previous, next, FALL_PER_FRAME) : next;
      draw(canvas, levelsRef.current, palette);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [analyser, playing, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Frequency spectrum, 20 Hz to 20 kHz"
      className={cn("block h-24 w-full rounded-md bg-well", className)}
    />
  );
}
