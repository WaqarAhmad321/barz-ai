import { useEffect, useState } from "react";
import { BAR_GAP_PX, BAR_RADIUS_PX, BAR_WIDTH_PX, MIN_BAR_HEIGHT_PX } from "./waveform-geometry";

export function themeColor(element: Element, token: string): string {
  return getComputedStyle(element).getPropertyValue(token).trim();
}

export function drawBars(canvas: HTMLCanvasElement, bars: readonly number[], color: string): void {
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
  context.fillStyle = color;
  bars.forEach((peak, index) => {
    const barHeight = Math.max(MIN_BAR_HEIGHT_PX, peak * height);
    const x = index * (BAR_WIDTH_PX + BAR_GAP_PX);
    context.beginPath();
    context.roundRect(x, (height - barHeight) / 2, BAR_WIDTH_PX, barHeight, BAR_RADIUS_PX);
    context.fill();
  });
}

export function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setVersion((current) => current + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => {
      observer.disconnect();
    };
  }, []);
  return version;
}
