import { useEffect, useRef } from "react";
import {
  CLIP_FROM_DB,
  DEFAULT_FLOOR_DB,
  DEFAULT_SEGMENTS,
  holdPeak,
  levelToSegments,
  segmentThresholds,
  type HeldPeak,
} from "@/shared/ui/level-segments";
import type { Microphone } from "../api/recorder";

const FRAME_MS = 60;
const THRESHOLDS = segmentThresholds(DEFAULT_SEGMENTS, DEFAULT_FLOOR_DB);

// The open microphone's level: segments for the level now, the last second's peak in dB. It
// writes to the page directly, so a moving meter never renders React.
export function InputMeter({ mic }: { mic: Microphone }) {
  const segments = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let held: HeldPeak | null = null;
    let last = 0;
    let handle = requestAnimationFrame(function tick(now) {
      if (now - last >= FRAME_MS && segments.current !== null && readout.current !== null) {
        last = now;
        const { peakDbfs } = mic.level();
        held = holdPeak(held, peakDbfs, now);
        const states = levelToSegments(peakDbfs);
        [...segments.current.children].forEach((segment, index) => {
          segment.setAttribute("data-level", states[index] ?? "off");
        });
        const peak = Math.round(Math.max(DEFAULT_FLOOR_DB, held.db));
        readout.current.textContent =
          peak > CLIP_FROM_DB ? "Too loud" : `${peak < 0 ? "−" : ""}${String(Math.abs(peak))} dB`;
      }
      handle = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [mic]);

  return (
    <div role="group" aria-label="Input level" className="flex items-center gap-2 type-data">
      <span className="text-ink-soft">In</span>
      <div
        ref={segments}
        aria-hidden
        className="flex h-3.5 w-28 gap-0.5 rounded-xs bg-well p-[3px]"
      >
        {THRESHOLDS.map((threshold) => (
          <span
            key={threshold}
            data-level="off"
            className="flex-1 rounded-[1px] bg-meter-off data-[level=clip]:bg-meter-clip data-[level=hot]:bg-meter-hot data-[level=ok]:bg-meter-ok"
          />
        ))}
      </div>
      <span ref={readout} className="w-14 whitespace-nowrap text-ink-soft" />
    </div>
  );
}
