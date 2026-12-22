import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { STEM_NAMES, type StemSplit, type Take, type TakeRole } from "@barz/shared";
import { lanePlayback } from "@/shared/studio/lane-playback";
import { useTransport } from "@/shared/audio/transport-context";
import { decodedFileQuery } from "@/shared/audio/use-decoded";
import {
  EMPTY_LANE_MIX,
  LaneMixContext,
  dropLanes,
  laneAudible,
  laneGain,
  muteLanes,
  setLaneVolume,
  stemLaneId,
  toggleMute,
  toggleSolo,
  unmuteLanes,
  type LaneId,
  type LaneMix,
  type LaneMixValue,
  type LaneTrims,
} from "@/shared/studio/lane-mix";
import type { LiveTake } from "@/shared/studio/live-take";
import { BeatDownbeatsContext } from "@/shared/studio/bar-clock-context";
import { useStudio } from "@/shared/studio/studio-context";
import {
  StudioSessionContext,
  type LivePlayer,
  type PreparedSession,
  type MeterPoint,
  type RecordingControl,
  type StepAction,
  type StudioSessionValue,
} from "@/shared/studio/studio-session";
import { beatAnalysisQuery, beatQuery, songTakesQuery } from "../api/studio-api";
import { useStudioBeat } from "../api/use-studio-beat";
import { splitLayout, type SplitLayout } from "@/shared/studio/split-layout";

const MS_PER_SECOND = 1000;
export const BEAT_SOURCE_ID = "studio-beat";

interface WantedSource {
  readonly id: string;
  readonly lane: LaneId;
  readonly file_id: string;
  readonly offset_seconds: number;
  // Already decoded on this device, so nothing is fetched.
  readonly buffer?: AudioBuffer | undefined;
}

function takeSourceId(takeId: string): string {
  return `take:${takeId}`;
}

// What plays besides the lanes' own mute and solo: an auditioned take sounds alone with the beat,
// and a lane being recorded over keeps its old take quiet.
interface Focus {
  readonly audition_id: string | null;
  readonly hushed: TakeRole | null;
}

const NO_FOCUS: Focus = { audition_id: null, hushed: null };

function sourceAudible(source: WantedSource, mix: LaneMix, focus: Focus): boolean {
  if (focus.audition_id !== null) {
    return source.lane === "beat" || source.id === takeSourceId(focus.audition_id);
  }
  return source.lane !== focus.hushed && laneAudible(mix, source.lane);
}

const STEM_LANES = STEM_NAMES.map(stemLaneId);

function wantedSources(
  beatFileId: string | null,
  takes: readonly Take[],
  split: SplitLayout | null,
  localTakes: ReadonlyMap<string, AudioBuffer>,
  auditionId: string | null,
): WantedSource[] {
  return [
    ...(beatFileId === null
      ? []
      : [{ id: BEAT_SOURCE_ID, lane: "beat" as const, file_id: beatFileId, offset_seconds: 0 }]),
    ...lanePlayback(takes, new Set(localTakes.keys()), auditionId).map((take) => ({
      id: takeSourceId(take.take_id),
      lane: take.role,
      file_id: take.file_id,
      offset_seconds: take.offset_seconds,
      ...(localTakes.has(take.take_id) ? { buffer: localTakes.get(take.take_id) } : {}),
    })),
    ...(split?.stems ?? []).map((stem) => ({
      id: `stem:${stem.name}`,
      lane: stem.lane,
      file_id: stem.file_id,
      offset_seconds: stem.start_seconds,
    })),
  ];
}

function laneSilent(mix: LaneMix, livePlayer: LivePlayer | null, lane: LaneId): boolean {
  return !laneAudible(mix, lane) || (livePlayer?.lanes.includes(lane) ?? false);
}

function sourceKey(source: WantedSource): string {
  return `${source.file_id}@${String(source.offset_seconds)}`;
}

function createLiveTakeStore() {
  let current: LiveTake | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (take: LiveTake | null) => {
      current = take;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// The song's session on the shell transport: the beat, each lane's playing take and the open
// split's stems, decoded the first time anything plays and kept in step after that; the lanes'
// mute, solo and volume.
export function StudioSession({ children }: { children: ReactNode }) {
  const studio = useStudio();
  const transport = useTransport();
  const queryClient = useQueryClient();
  const { beat } = useStudioBeat();
  const takes = useQuery(songTakesQuery(studio.song_id));
  const [mix, setMix] = useState<LaneMix>(EMPTY_LANE_MIX);
  const [armed, setArmed] = useState(false);
  const [recording, setRecordingControl] = useState<RecordingControl | null>(null);
  const [liveTakes] = useState(createLiveTakeStore);
  const [openSplit, setOpenSplit] = useState<StemSplit | null>(null);
  const [trims, setTrims] = useState<LaneTrims | null>(null);
  const [localTakes, setLocalTakes] = useState<ReadonlyMap<string, AudioBuffer>>(new Map());
  const [focus, setFocus] = useState<Focus>(NO_FOCUS);
  const [livePlayer, setLivePlayer] = useState<LivePlayer | null>(null);
  const stepAction = useRef<StepAction | null>(null);
  const quieted = useRef<readonly LaneId[]>([]);
  const loaded = useRef(new Map<string, string>());

  const beatId = studio.song.beat?.id ?? null;
  const analysis = useQuery({ ...beatAnalysisQuery(beatId ?? ""), enabled: beatId !== null });
  const downbeats = beatId === null ? null : (analysis.data?.analysis?.grid.downbeats_ms ?? null);
  const beatFileId = beat?.files.sync_id ?? null;
  const takeItems = takes.data?.items;
  const layout = useMemo(
    () => (openSplit === null ? null : splitLayout(openSplit, studio.song_id, takeItems ?? [])),
    [openSplit, studio.song_id, takeItems],
  );
  const wanted = useMemo(
    () => wantedSources(beatFileId, takeItems ?? [], layout, localTakes, focus.audition_id),
    [beatFileId, takeItems, layout, localTakes, focus.audition_id],
  );

  const load = useCallback(
    async (sources: readonly WantedSource[], heard: Focus): Promise<PreparedSession> => {
      const buffers = await Promise.all(
        sources.map((source) =>
          source.buffer === undefined
            ? queryClient.query(decodedFileQuery(source.file_id))
            : Promise.resolve(source.buffer),
        ),
      );
      const ids = new Set(sources.map((source) => source.id));
      for (const id of loaded.current.keys()) {
        if (!ids.has(id)) {
          transport.removeSource(id);
          loaded.current.delete(id);
        }
      }
      let beatSeconds: number | null = null;
      sources.forEach((source, index) => {
        const buffer = buffers[index];
        if (buffer === undefined) {
          return;
        }
        if (source.id === BEAT_SOURCE_ID) {
          beatSeconds = buffer.duration;
        }
        if (loaded.current.get(source.id) === sourceKey(source)) {
          return;
        }
        transport.setSource({
          id: source.id,
          buffer,
          offset_seconds: source.offset_seconds,
          gain: laneGain(mix, trims, source.lane),
          muted: !sourceAudible(source, mix, heard) || laneSilent(mix, livePlayer, source.lane),
        });
        loaded.current.set(source.id, sourceKey(source));
      });
      return { beat_seconds: beatSeconds };
    },
    [queryClient, transport, mix, trims, livePlayer],
  );

  // The beat and the playing takes are fetched and decoded as soon as the song opens, so the first
  // Play or Record doesn't wait for a download.
  useEffect(() => {
    for (const source of wanted) {
      if (source.buffer === undefined) {
        queryClient.query(decodedFileQuery(source.file_id)).catch(() => undefined);
      }
    }
  }, [queryClient, wanted]);

  // After the first play the sources follow the takes (a kept take joins its lane), except while
  // a take records.
  useEffect(() => {
    if (!armed || recording !== null) {
      return;
    }
    load(wanted, focus).catch(() => undefined);
  }, [armed, recording, wanted, load, focus]);

  useEffect(() => {
    for (const source of wanted) {
      transport.setMuted(
        source.id,
        !sourceAudible(source, mix, focus) || laneSilent(mix, livePlayer, source.lane),
      );
      transport.setGain(source.id, laneGain(mix, trims, source.lane));
    }
  }, [mix, trims, livePlayer, wanted, transport, focus]);

  const laneMix = useMemo<LaneMixValue>(
    () => ({
      mix,
      toggleMute: (lane) => {
        setMix((current) => toggleMute(current, lane));
      },
      toggleSolo: (lane) => {
        setMix((current) => toggleSolo(current, lane));
      },
      setVolume: (lane, volume) => {
        setMix((current) => setLaneVolume(current, lane, volume));
      },
    }),
    [mix],
  );

  // A new split replaces the old one's lanes and gives back the lanes the old one quieted; the
  // lanes it quiets itself are only those the artist hadn't muted already.
  const openSplitOnTransport = useCallback(
    (split: StemSplit | null) => {
      const next =
        split === null ? null : splitLayout(split, studio.song_id, takes.data?.items ?? []);
      const base = unmuteLanes(dropLanes(mix, STEM_LANES), quieted.current);
      const quiet = (next?.quiet_lanes ?? []).filter((lane) => !base.muted.includes(lane));
      quieted.current = quiet;
      setMix(muteLanes(base, quiet));
      setOpenSplit(next === null ? null : split);
    },
    [mix, studio.song_id, takes.data?.items],
  );

  const meterTap = useCallback(
    (point: MeterPoint): AudioNode | null => {
      if (point === "master") {
        return transport.masterOutput();
      }
      const source = wanted.find((item) => item.lane === point);
      return source === undefined ? null : transport.output(source.id);
    },
    [transport, wanted],
  );
  const setLaneTrims = useCallback((next: LaneTrims | null) => {
    setTrims(next);
  }, []);
  const setStepAction = useCallback((action: StepAction | null) => {
    stepAction.current = action;
  }, []);
  const runStepAction = useCallback((row: string) => stepAction.current?.(row) ?? false, []);

  // Stable, so a page can register and clear its recording from an effect.
  const setRecording = useCallback((control: RecordingControl | null) => {
    setRecordingControl(control);
  }, []);

  const keepLocalTake = useCallback((takeId: string, buffer: AudioBuffer) => {
    setLocalTakes((current) => new Map(current).set(takeId, buffer));
  }, []);
  const hushLane = useCallback(
    (hushed: TakeRole | null) => {
      const next = { audition_id: null, hushed };
      setFocus(next);
      // At once, not after a render: the capture starts on this same press.
      for (const source of wanted) {
        transport.setMuted(source.id, !sourceAudible(source, mix, next));
      }
    },
    [transport, wanted, mix],
  );
  const playTake = useCallback(
    async (take: Take) => {
      const heard = { audition_id: take.id, hushed: null };
      setArmed(true);
      setFocus(heard);
      const others = (takeItems ?? []).filter((item) => item.id !== take.id);
      await load(wantedSources(beatFileId, [take, ...others], layout, localTakes, take.id), heard);
      await transport.playFrom(take.offset_ms / MS_PER_SECOND);
    },
    [load, transport, takeItems, beatFileId, layout, localTakes],
  );
  const localTakeIds = useMemo(() => new Set(localTakes.keys()), [localTakes]);

  const session = useMemo<StudioSessionValue>(
    () => ({
      playable: wanted.length > 0,
      audition_id: focus.audition_id,
      local_take_ids: localTakeIds,
      keepLocalTake,
      localTake: (takeId) => localTakes.get(takeId) ?? null,
      hushLane,
      lane_hushed: focus.hushed !== null,
      playTake,
      // Reads the beat and the takes first when the shell hasn't loaded them yet, so a page that
      // prepares on arrival (the booth) never gets a session without its beat.
      prepare: async () => {
        setArmed(true);
        // Resuming a paused take keeps to that take; anything else plays the whole song.
        const heard =
          transport.getSnapshot().status === "paused" ? focus : { ...focus, audition_id: null };
        setFocus(heard);
        const [beatDetail, takeList] = await Promise.all([
          beatId === null ? null : queryClient.query(beatQuery(beatId)),
          queryClient.query(songTakesQuery(studio.song_id)),
        ]);
        await livePlayer?.settled();
        const splitNow =
          openSplit === null ? null : splitLayout(openSplit, studio.song_id, takeList.items);
        return load(
          wantedSources(
            beatDetail?.files.sync_id ?? null,
            takeList.items,
            splitNow,
            localTakes,
            heard.audition_id,
          ),
          heard,
        );
      },
      recording: recording !== null,
      setRecording,
      stopRecording: () => {
        recording?.stop();
      },
      setLiveTake: liveTakes.set,
      subscribeLiveTake: liveTakes.subscribe,
      getLiveTake: liveTakes.get,
      open_split: openSplit,
      openSplit: openSplitOnTransport,
      meterTap,
      setLaneTrims,
      live_player: livePlayer,
      setLivePlayer,
      setStepAction,
      runStepAction,
    }),
    [
      load,
      wanted,
      focus,
      localTakes,
      localTakeIds,
      keepLocalTake,
      hushLane,
      playTake,
      transport,
      beatId,
      queryClient,
      studio.song_id,
      recording,
      setRecording,
      liveTakes,
      openSplit,
      openSplitOnTransport,
      meterTap,
      setLaneTrims,
      livePlayer,
      setStepAction,
      runStepAction,
    ],
  );

  return (
    <StudioSessionContext value={session}>
      <LaneMixContext value={laneMix}>
        <BeatDownbeatsContext value={downbeats}>{children}</BeatDownbeatsContext>
      </LaneMixContext>
    </StudioSessionContext>
  );
}
