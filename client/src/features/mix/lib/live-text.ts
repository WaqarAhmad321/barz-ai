import type { Mix } from "@barz/shared";
import { OFFLINE_ONLY_STAGES } from "../live/live-params";
import type { LiveSide } from "../live/engine";
import { orderIsDefault, paramValue, stageIsOn } from "./rack-state";
import { VOCAL_CHAIN } from "./stage-registry";

export const COMPARE_LABELS = { a: "Original", b: "Mixed" } as const;

export function playingText(side: LiveSide, playing: boolean): string {
  const name = side === "original" ? "Original" : "Mixed";
  return playing ? `Playing: ${name}` : `${name} is ready to play`;
}

export function matchText({
  side,
  matchLoudness,
  matchDb,
  matchCapped,
}: {
  readonly side: LiveSide;
  readonly matchLoudness: boolean;
  readonly matchDb: number;
  readonly matchCapped: boolean;
}): string {
  if (!matchLoudness) return "Unmatched: the louder side may sound better";
  if (side === "original" && matchCapped) {
    return "Original is as loud as it goes without clipping, a little under the mix";
  }
  if (side === "mixed" || matchDb === 0) return "Original plays at the mix's loudness";
  return `Level matched: ${matchDb > 0 ? "+" : "−"}${Math.abs(matchDb).toFixed(1)} dB on Original`;
}

function crushes(track: Mix["tracks"][number]): boolean {
  const bits = paramValue(track, "color", "bit_depth");
  return bits !== null && track.bypass.color !== true;
}

// What is switched on but only the final render applies, by name, for the whole mix.
export function skippedLive(mix: Pick<Mix, "tracks" | "master">): string[] {
  const { tracks } = mix;
  return [
    ...VOCAL_CHAIN.filter(
      (entry) =>
        OFFLINE_ONLY_STAGES.some((stage) => stage === entry.id) &&
        tracks.some((track) => stageIsOn(track, entry)),
    ).map((entry) => entry.title),
    ...(tracks.some(crushes) ? ["Bit crusher"] : []),
    ...(mix.master.mono_bass_hz === "off" ? [] : ["Mono bass"]),
    ...(tracks.every((track) => orderIsDefault(track.stage_order))
      ? []
      : ["Your changed effect order"]),
  ];
}
