import { useRef } from "react";
import { cn } from "@/shared/lib/utils";
import { useTransportFrame } from "./transport-context";

export function Playhead({
  pixelsPerSecond,
  originSeconds = 0,
  className,
}: {
  pixelsPerSecond: number;
  originSeconds?: number;
  className?: string;
}) {
  const line = useRef<HTMLDivElement>(null);
  useTransportFrame((position) => {
    if (line.current !== null) {
      line.current.style.transform = `translateX(${(position - originSeconds) * pixelsPerSecond}px)`;
    }
  });
  return (
    <div
      ref={line}
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-0 left-0 w-0.5 -translate-x-px bg-ink",
        className,
      )}
    />
  );
}
