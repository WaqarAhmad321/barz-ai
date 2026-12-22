import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/shared/lib/utils";
import { formatDuration } from "./musical-time";
import { useTransport, useTransportFrame, useTransportState } from "./transport-context";
import { isSeekKey, secondsAtOffset, seekTarget, stepSeconds } from "./waveform-geometry";

const PERCENT = 100;

// The song's position as a slider. It draws straight to the DOM on each frame, so playing and
// dragging never render React, and it seeks from the first press.
export function SeekBar({
  durationSeconds,
  bpm = null,
  disabled = false,
  className,
}: {
  // The length to show before anything is loaded on the transport.
  durationSeconds: number;
  bpm?: number | null;
  disabled?: boolean;
  className?: string;
}) {
  const transport = useTransport();
  const loaded = useTransportState().duration;
  const duration = loaded > 0 ? loaded : durationSeconds;
  const slider = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const inert = disabled || duration <= 0;

  useTransportFrame((position) => {
    const seconds = Math.max(0, position);
    const share = duration > 0 ? Math.min(1, seconds / duration) : 0;
    if (fill.current !== null) {
      fill.current.style.transform = `scaleX(${String(share)})`;
    }
    if (thumb.current !== null) {
      thumb.current.style.left = `${String(share * PERCENT)}%`;
    }
    slider.current?.setAttribute("aria-valuenow", String(Math.round(seconds)));
    slider.current?.setAttribute(
      "aria-valuetext",
      `${formatDuration(seconds)} of ${formatDuration(duration)}`,
    );
  });

  const seekTo = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    transport.seek(secondsAtOffset(event.clientX - bounds.left, bounds.width, duration));
  };

  return (
    <div
      ref={slider}
      role="slider"
      tabIndex={inert ? -1 : 0}
      aria-label="Position in the song"
      aria-disabled={inert}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={0}
      onPointerDown={(event) => {
        if (inert) return;
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        seekTo(event);
      }}
      onPointerMove={(event) => {
        if (dragging.current) seekTo(event);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onKeyDown={(event) => {
        if (inert || !isSeekKey(event.key)) return;
        event.preventDefault();
        transport.seek(
          seekTarget(event.key, Math.max(0, transport.position()), duration, stepSeconds(bpm)),
        );
      }}
      className={cn(
        "group relative flex h-10 touch-none items-center rounded-xs select-none focus-visible:outline-offset-2",
        inert ? "opacity-50" : "cursor-pointer",
        className,
      )}
    >
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-control">
        <div ref={fill} className="absolute inset-0 origin-left bg-ink" />
      </div>
      <div
        ref={thumb}
        aria-hidden
        className="absolute top-1/2 size-3.5 -translate-1/2 rounded-full bg-ink group-active:scale-125"
      />
    </div>
  );
}
