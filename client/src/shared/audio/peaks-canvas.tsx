import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/utils";
import { resamplePeaks, type PeaksDocument } from "./peaks";
import { drawBars, themeColor, useThemeVersion } from "./peaks-drawing";
import { barCount } from "./waveform-geometry";

// A still waveform of a whole file at a given width, for clips on a timeline lane.
export function PeaksCanvas({
  peaks,
  widthPx,
  className,
}: {
  peaks: PeaksDocument;
  widthPx: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeVersion = useThemeVersion();
  useEffect(() => {
    const element = canvas.current;
    if (element === null || widthPx <= 0) {
      return;
    }
    drawBars(element, resamplePeaks(peaks.data, barCount(widthPx)), themeColor(element, "--ink-soft"));
  }, [peaks, widthPx, themeVersion]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      style={{ width: widthPx }}
      className={cn("block h-full", className)}
    />
  );
}
