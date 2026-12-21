import { STEM_NAMES, TAKE_ROLES, type Mix, type MixTrack, type StemName } from "@barz/shared";
import {
  laneAudible,
  stemLaneId,
  type LaneMix,
  type LaneTrims,
  type StemLaneId,
} from "@/shared/studio/lane-mix";
import { STEM_LANE_LOOKS } from "@/shared/studio/stem-lanes";
import { chainInOrder, type StageEntry } from "./stage-registry";
import { stageIsOn } from "./rack-state";

export const ROLE_LABELS: Readonly<Record<MixTrack["role"], string>> = {
  main: "Main",
  double: "Double",
  adlib: "Ad-lib",
};

// One channel strip on the console: the beat, each vocal track of the mix, then the open split's
// stems. A strip's lane is the timeline lane it shares mute, solo and meter with.
export type ConsoleStrip =
  | { readonly kind: "beat"; readonly id: "beat"; readonly lane: "beat"; readonly label: string }
  | {
      readonly kind: "track";
      readonly id: string;
      readonly lane: MixTrack["role"];
      readonly label: string;
      readonly track: MixTrack;
      // Another track of this role shares its lane's mute, solo and meter.
      readonly shares_lane: boolean;
      // The lane's playing take: its meter and fader act on the shell transport too.
      readonly on_transport: boolean;
    }
  | {
      readonly kind: "stem";
      readonly id: StemLaneId;
      readonly lane: StemLaneId;
      readonly label: string;
      readonly stem: StemName;
    };

export function consoleStrips(
  mix: Pick<Mix, "beat_id" | "tracks">,
  openStems: readonly StemName[],
  playingTakeIds: ReadonlySet<string>,
): ConsoleStrip[] {
  const beat: ConsoleStrip[] =
    mix.beat_id === null ? [] : [{ kind: "beat", id: "beat", lane: "beat", label: "Beat" }];
  const tracks = TAKE_ROLES.flatMap((role) => {
    const ofRole = mix.tracks.filter((track) => track.role === role);
    return ofRole.map((track, index): ConsoleStrip => ({
      kind: "track",
      id: track.id,
      lane: role,
      label: ofRole.length > 1 ? `${ROLE_LABELS[role]} ${String(index + 1)}` : ROLE_LABELS[role],
      track,
      shares_lane: ofRole.length > 1,
      on_transport: playingTakeIds.has(track.take_id),
    }));
  });
  const stems = STEM_NAMES.filter((name) => openStems.includes(name)).map((name): ConsoleStrip => ({
    kind: "stem",
    id: stemLaneId(name),
    lane: stemLaneId(name),
    label: STEM_LANE_LOOKS[name].label,
    stem: name,
  }));
  return [...beat, ...tracks, ...stems];
}

// The faders' trims on the shell transport: the beat's, and per vocal lane the track of the
// take that lane plays (a lane plays one take).
export function laneTrims(
  mix: Pick<Mix, "beat" | "tracks">,
  playingTakeIds: ReadonlySet<string>,
): LaneTrims {
  const roles = Object.fromEntries(
    TAKE_ROLES.flatMap((role) => {
      const track = mix.tracks.find(
        (item) => item.role === role && playingTakeIds.has(item.take_id),
      );
      return track === undefined ? [] : [[role, track.gain_trim_db]];
    }),
  );
  return { beat: mix.beat.gain_trim_db, ...roles };
}

// What live sound plays: the mix with the console's mute and solo laid over it, so the browser
// preview agrees with the lanes and the strips.
export function monitoredMix(mix: Mix, lanes: LaneMix): Mix {
  return {
    ...mix,
    beat: { ...mix.beat, mute: mix.beat.mute || !laneAudible(lanes, "beat") },
    tracks: mix.tracks.map((track) => ({
      ...track,
      mute: track.mute || !laneAudible(lanes, track.role),
    })),
  };
}

// The solo set a mix preview renders: the tracks on soloed lanes, and the beat when its lane is.
export function previewSolo(mix: Pick<Mix, "tracks">, lanes: LaneMix): string[] {
  return [
    ...(lanes.soloed.includes("beat") ? ["beat"] : []),
    ...mix.tracks.filter((track) => lanes.soloed.includes(track.role)).map((track) => track.id),
  ];
}

export interface ChainChips {
  readonly shown: readonly StageEntry[];
  readonly more: number;
}

// Input level is gain staging every track has, not an effect worth a chip.
const UNCHIPPED_STAGES: ReadonlySet<string> = new Set(["input"]);

// A strip's effect chain at a glance: the stages that are on, in the order they run, past the
// always-on ones and the input level.
export function chainChips(track: MixTrack, max: number): ChainChips {
  const on = chainInOrder(track.stage_order).filter(
    (entry) =>
      entry.toggle !== "locked" && !UNCHIPPED_STAGES.has(entry.id) && stageIsOn(track, entry),
  );
  return { shown: on.slice(0, max), more: Math.max(0, on.length - max) };
}

// A chip on a strip opens the effects rack at its stage's card.
export const EFFECTS_RACK_ID = "effects-rack";

export function stageAnchorId(stage: string): string {
  return `effect-${stage}`;
}

// The Next button's "Render the mix" (row 5b) runs on this page.
export const RENDER_MIX_ROW = "5b";

export function runsRenderMix(row: string): boolean {
  return row === RENDER_MIX_ROW;
}
