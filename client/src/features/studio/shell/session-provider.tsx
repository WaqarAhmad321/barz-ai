import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { STEM_NAMES, type StemSplit, type Take } from "@barz/shared";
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

export const BEAT_SOURCE_ID = "studio-beat";

interface WantedSource {
  readonly id: string;
  readonly lane: LaneId;
  readonly file_id: string;
  readonly offset_seconds: number;
}

const STEM_LANES = STEM_NAMES.map(stemLaneId);

function wantedSources(
  beatFileId: string | null,
  takes: readonly Take[],
  split: SplitLayout | null,
): WantedSource[] {
  return [
    ...(beatFileId === null
      ? []
      : [{ id: BEAT_SOURCE_ID, lane: "beat" as const, file_id: beatFileId, offset_seconds: 0 }]),
    ...lanePlayback(takes).map((take) => ({
      id: `take:${take.take_id}`,
      lane: take.role,
      file_id: take.file_id,
      offset_seconds: take.offset_seconds,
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
    () => wantedSources(beatFileId, takeItems ?? [], layout),
    [beatFileId, takeItems, layout],
  );

  const load = useCallback(
    async (sources: readonly WantedSource[]): Promise<PreparedSession> => {
      const buffers = await Promise.all(
        sources.map((source) => queryClient.query(decodedFileQuery(source.file_id))),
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
          muted: laneSilent(mix, livePlayer, source.lane),
        });
        loaded.current.set(source.id, sourceKey(source));
      });
      return { beat_seconds: beatSeconds };
    },
    [queryClient, transport, mix, trims, livePlayer],
  );

  // After the first play the sources follow the takes (a kept take joins its lane), except while
  // a take records.
  useEffect(() => {
    if (!armed || recording !== null) {
      return;
    }
    load(wanted).catch(() => undefined);
  }, [armed, recording, wanted, load]);

  useEffect(() => {
    for (const source of wanted) {
      transport.setMuted(source.id, laneSilent(mix, livePlayer, source.lane));
      transport.setGain(source.id, laneGain(mix, trims, source.lane));
    }
  }, [mix, trims, livePlayer, wanted, transport]);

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

  const session = useMemo<StudioSessionValue>(
    () => ({
      // Reads the beat and the takes first when the shell hasn't loaded them yet, so a page that
      // prepares on arrival (the booth) never gets a session without its beat.
      prepare: async () => {
        setArmed(true);
        const [beatDetail, takeList] = await Promise.all([
          beatId === null ? null : queryClient.query(beatQuery(beatId)),
          queryClient.query(songTakesQuery(studio.song_id)),
        ]);
        await livePlayer?.settled();
        const splitNow =
          openSplit === null ? null : splitLayout(openSplit, studio.song_id, takeList.items);
        return load(wantedSources(beatDetail?.files.sync_id ?? null, takeList.items, splitNow));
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
