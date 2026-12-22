import { createContext, use, useSyncExternalStore } from "react";
import type { StemSplit, Take, TakeRole } from "@barz/shared";
import type { LaneId, LaneTrims } from "./lane-mix";
import type { LiveTake } from "./live-take";

export interface PreparedSession {
  // The beat's length on the transport, or null when the song has no playable beat.
  readonly beat_seconds: number | null;
}

// Where a meter listens on the transport: one lane's playing source, or the whole output.
export type MeterPoint = LaneId | "master";

// A page's own run for a Next action row that means "on this step" (5a: create the mix, 5b: render it); true
// when it handled the row.
export type StepAction = (row: string) => boolean;

// A page that plays some lanes itself, on the transport's clock (the Mix page's live mix): the
// transport keeps time for them and stays silent on those lanes.
export interface LivePlayer {
  readonly lanes: readonly LaneId[];
  // Settles when the player can sound, so the first play waits for it.
  readonly settled: () => Promise<void>;
}

export interface RecordingControl {
  readonly stop: () => void;
}

// What the song's shell gives pages that play on its transport (app-ui.md → Studio v2).
export interface StudioSessionValue {
  // Decodes the beat and each lane's playing take onto the shell transport; rejects when a file
  // can't be loaded.
  readonly prepare: () => Promise<PreparedSession>;
  // Whether the song has anything the transport can play: a beat, a take or an open split.
  readonly playable: boolean;
  // Plays one take with the beat and nothing else, from the take's first sample to its last.
  readonly playTake: (take: Take) => Promise<void>;
  // The take `playTake` last put on the transport, until the whole song plays again.
  readonly audition_id: string | null;
  // Takes this device holds decoded, playable before the server has processed them.
  readonly local_take_ids: ReadonlySet<string>;
  readonly keepLocalTake: (takeId: string, buffer: AudioBuffer) => void;
  readonly localTake: (takeId: string) => AudioBuffer | null;
  // Silences a lane's kept take while a new take for that lane records or is reviewed.
  readonly hushLane: (role: TakeRole | null) => void;
  // A new take is being recorded or reviewed: another take would play over it.
  readonly lane_hushed: boolean;
  // A take is recording: the transport's sources hold still (a reschedule would move the beat
  // under the capture) and the transport bar's stop and Space end the take.
  readonly recording: boolean;
  readonly setRecording: (control: RecordingControl | null) => void;
  readonly stopRecording: () => void;
  readonly setLiveTake: (take: LiveTake | null) => void;
  readonly subscribeLiveTake: (listener: () => void) => () => void;
  readonly getLiveTake: () => LiveTake | null;
  // The split whose four stems play on the transport and lie on the timeline (the stems tray
  // opens one); opening a split quiets the lanes that would play over it.
  readonly open_split: StemSplit | null;
  readonly openSplit: (split: StemSplit | null) => void;
  // The post-fader node a meter can listen to, or null while that lane has nothing loaded.
  readonly meterTap: (point: MeterPoint) => AudioNode | null;
  // The console's faders on the transport while it is open; null gives the lanes back their level.
  readonly setLaneTrims: (trims: LaneTrims | null) => void;
  readonly live_player: LivePlayer | null;
  readonly setLivePlayer: (player: LivePlayer | null) => void;
  readonly setStepAction: (action: StepAction | null) => void;
  readonly runStepAction: (row: string) => boolean;
}

export const StudioSessionContext = createContext<StudioSessionValue | null>(null);

export function useStudioSession(): StudioSessionValue {
  const session = use(StudioSessionContext);
  if (session === null) {
    throw new Error("useStudioSession needs the studio's session provider above it.");
  }
  return session;
}

export function useLiveTake(): LiveTake | null {
  const session = useStudioSession();
  return useSyncExternalStore(session.subscribeLiveTake, session.getLiveTake, session.getLiveTake);
}
