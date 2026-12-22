import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { EditorPlayer, PlayerSnapshot } from "./editor-player";

export function usePlayerState(player: EditorPlayer): PlayerSnapshot {
  return useSyncExternalStore(player.subscribe, player.getSnapshot);
}

// Calls back with the position on every frame while playing, and once on every other change.
export function usePlayerFrame(
  player: EditorPlayer,
  onFrame: (seconds: number, playing: boolean) => void,
) {
  const report = useEffectEvent(onFrame);
  useEffect(() => {
    let frame: number | null = null;
    const step = () => {
      const { playing } = player.getSnapshot();
      report(player.position(), playing);
      frame = playing ? requestAnimationFrame(step) : null;
    };
    const wake = () => {
      if (frame === null) {
        step();
      }
    };
    wake();
    const unsubscribe = player.subscribe(wake);
    return () => {
      unsubscribe();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [player]);
}
