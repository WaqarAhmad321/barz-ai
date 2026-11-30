import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";
import type { Microphone } from "../api/recorder";

const FRAME_MS = 100;
const HOLD_MS = 1000;
const AMBER_DBFS = -6;
const RED_DBFS = -1;
const FLOOR_DBFS = -60;

function width(dbfs: number): string {
  return `${String(Math.max(0, Math.min(100, ((dbfs - FLOOR_DBFS) / -FLOOR_DBFS) * 100)))}%`;
}

// Peak and RMS in dBFS with a peak hold: amber above −6, red at −1.
export function InputMeter({ mic }: { mic: Microphone }) {
  const [level, setLevel] = useState({ peak: FLOOR_DBFS, rms: FLOOR_DBFS, hold: FLOOR_DBFS });

  useEffect(() => {
    let hold = FLOOR_DBFS;
    let holdAt = 0;
    let last = 0;
    let handle = requestAnimationFrame(function tick(now) {
      if (now - last >= FRAME_MS) {
        last = now;
        const { peakDbfs, rmsDbfs } = mic.level();
        if (peakDbfs >= hold || now - holdAt > HOLD_MS) {
          hold = peakDbfs;
          holdAt = now;
        }
        setLevel({ peak: peakDbfs, rms: rmsDbfs, hold });
      }
      handle = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [mic]);

  const tone =
    level.hold >= RED_DBFS ? "bg-danger" : level.hold > AMBER_DBFS ? "bg-warning" : "bg-success";
  const state = level.hold >= RED_DBFS ? "Clipping" : level.hold > AMBER_DBFS ? "Hot" : "Good";
  return (
    <div className="grid gap-1">
      <div className="relative h-3 overflow-hidden rounded-full bg-raised" aria-hidden>
        <div
          className={cn("absolute inset-y-0 left-0 opacity-50", tone)}
          style={{ width: width(level.peak) }}
        />
        <div
          className={cn("absolute inset-y-0 left-0", tone)}
          style={{ width: width(level.rms) }}
        />
        <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: width(level.hold) }} />
      </div>
      <p className="type-label text-ink-soft">
        Input {Math.round(level.hold)} dBFS peak · {state}
      </p>
    </div>
  );
}
