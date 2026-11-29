import { useSyncExternalStore } from "react";

const MS_PER_SECOND = 1000;

function subscribeToSeconds(onChange: () => void): () => void {
  const timer = window.setInterval(onChange, MS_PER_SECOND);
  return () => {
    window.clearInterval(timer);
  };
}

function currentSecond(): number {
  return Math.floor(Date.now() / MS_PER_SECOND);
}

export function useSecondsUntil(deadlineMs: number | null): number {
  const second = useSyncExternalStore(subscribeToSeconds, currentSecond, currentSecond);
  if (deadlineMs === null) {
    return 0;
  }
  return Math.max(0, Math.ceil(deadlineMs / MS_PER_SECOND) - second);
}
