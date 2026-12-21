import { useCallback, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { DEFAULT_DOCK_PX } from "../lib/timeline-layout";
import { TimelineContext, type TimelineState } from "./timeline-context";

const TIMELINE_KEY = "barz:timeline";
const stored = z
  .string()
  .regex(/^(open|closed):\d{1,4}$/u)
  .transform((value) => {
    const [state, height] = value.split(":");
    return { open: state === "open", height_px: Number(height) };
  });

// The dock's open state and height, remembered per device.
export function TimelineProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(
    () => readStored("local", TIMELINE_KEY, stored) ?? { open: false, height_px: DEFAULT_DOCK_PX },
  );
  const save = useCallback((next: { open: boolean; height_px: number }) => {
    setState(next);
    writeStored(
      "local",
      TIMELINE_KEY,
      `${next.open ? "open" : "closed"}:${String(next.height_px)}`,
    );
  }, []);
  const value = useMemo<TimelineState>(
    () => ({
      open: state.open,
      heightPx: state.height_px,
      setOpen: (open) => {
        save({ ...state, open });
      },
      toggle: () => {
        save({ ...state, open: !state.open });
      },
      setHeight: (heightPx) => {
        save({ ...state, height_px: Math.round(heightPx) });
      },
    }),
    [save, state],
  );
  return <TimelineContext value={value}>{children}</TimelineContext>;
}
