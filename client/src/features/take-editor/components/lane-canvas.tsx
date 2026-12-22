import { useLayoutEffect, useRef } from "react";
import { useThemeVersion } from "@/shared/audio/peaks-drawing";
import { drawLane, type WavePiece } from "../lib/draw-lane";
import type { GridLine, View } from "../lib/view";
import type { WaveSummary } from "../lib/wave-summary";

const NO_AUDIO: WaveSummary = { peaks: new Float32Array(0), loudest: 0 };

export function LaneCanvas({
  view,
  summary,
  sampleRate,
  pieces,
  lines,
}: {
  view: View;
  summary: WaveSummary | null;
  sampleRate: number;
  pieces: readonly WavePiece[];
  lines: readonly GridLine[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeVersion = useThemeVersion();
  useLayoutEffect(() => {
    if (canvas.current !== null && view.width_px > 0) {
      drawLane(canvas.current, view, summary ?? NO_AUDIO, sampleRate, pieces, lines);
    }
  }, [view, summary, sampleRate, pieces, lines, themeVersion]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none sticky left-0 block h-full"
      style={{ width: view.width_px }}
    />
  );
}
