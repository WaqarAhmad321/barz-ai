import { useState } from "react";
import type { Take } from "@barz/shared";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { takeIsPlayable } from "@/shared/studio/lane-playback";
import { useStudioSession } from "@/shared/studio/studio-session";
import { notifyError } from "@/shared/ui/notify";

export type TakePlayState = "unavailable" | "idle" | "loading" | "playing";

// One take over the beat on the studio's transport: play, pause, and where it is.
export function usePlayTake(take: Take | null) {
  const session = useStudioSession();
  const transport = useTransport();
  const { status } = useTransportState();
  const [loading, setLoading] = useState(false);
  const mine = take !== null && session.audition_id === take.id;
  const state: TakePlayState =
    take === null || session.lane_hushed || !takeIsPlayable(take, session.local_take_ids)
      ? "unavailable"
      : loading
        ? "loading"
        : mine && status === "playing"
          ? "playing"
          : "idle";

  async function play(chosen: Take) {
    setLoading(true);
    try {
      await session.playTake(chosen);
    } catch {
      notifyError("Couldn't load that take. Check your connection and press play again.");
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    if (take === null || state === "unavailable" || state === "loading") {
      return;
    }
    if (state === "playing") {
      transport.pause();
    } else if (mine && status === "paused") {
      void transport.play();
    } else {
      void play(take);
    }
  }

  return { state, toggle };
}
