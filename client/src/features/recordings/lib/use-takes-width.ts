import { useState, type CSSProperties } from "react";
import { z } from "zod";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { clampTakesWidth, DEFAULT_TAKES_PX } from "./takes-width";

const WIDTH_KEY = "barz:takes-width";
const storedWidth = z
  .string()
  .regex(/^\d{1,4}$/u)
  .transform(Number);

// The Takes column's width, remembered per device.
export function useTakesWidth() {
  const [width, setWidth] = useState(() =>
    clampTakesWidth(readStored("local", WIDTH_KEY, storedWidth) ?? DEFAULT_TAKES_PX),
  );
  const style: CSSProperties & Record<"--takes-width", string> = {
    "--takes-width": `${String(width)}px`,
  };
  return {
    width,
    style,
    resize: (next: number) => {
      const clamped = clampTakesWidth(next);
      setWidth(clamped);
      writeStored("local", WIDTH_KEY, String(clamped));
    },
  };
}
