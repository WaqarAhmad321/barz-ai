import { useEffect, useState } from "react";

const TICK_MS = 30_000;

// The current time, refreshed twice a minute for "edited 4 min ago" style labels.
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}
