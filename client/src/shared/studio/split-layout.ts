import { STEM_NAMES, type StemName, type StemSplit, type Take } from "@barz/shared";
import { TAKE_LANE_IDS, stemLaneId, type LaneId, type StemLaneId } from "./lane-mix";

const MS_PER_SECOND = 1000;

export interface StemClip {
  readonly lane: StemLaneId;
  readonly name: StemName;
  readonly file_id: string;
  readonly peaks_id: string;
  readonly start_seconds: number;
  readonly duration_seconds: number;
}

export interface SplitLayout {
  readonly split_id: string;
  readonly title: string;
  readonly stems: readonly StemClip[];
  // The lanes opening the split mutes, so the split isn't heard twice or over another song.
  readonly quiet_lanes: readonly LaneId[];
}

// Where an open split's stems lie: a split of one of this song's takes sits where the take sits
// and quiets that take's lane; any other split (an upload, another song's take) starts at 0 s
// and quiets the beat and the take lanes.
export function splitLayout(
  split: StemSplit,
  songId: string,
  takes: readonly Take[],
): SplitLayout | null {
  const stems = split.stems;
  if (split.status !== "ready" || stems === null) {
    return null;
  }
  const take =
    split.source.kind === "take" && split.source.song_id === songId
      ? takes.find((candidate) => candidate.id === split.source.take_id)
      : undefined;
  const offsetSeconds = take === undefined ? 0 : Math.max(0, take.offset_ms / MS_PER_SECOND);
  return {
    split_id: split.id,
    title: split.title,
    stems: STEM_NAMES.map((name) => ({
      lane: stemLaneId(name),
      name,
      file_id: stems[name].file_id,
      peaks_id: stems[name].peaks_file_id,
      start_seconds: offsetSeconds,
      duration_seconds: stems[name].duration_ms / MS_PER_SECOND,
    })),
    quiet_lanes: take === undefined ? ["beat", ...TAKE_LANE_IDS] : [take.role],
  };
}
