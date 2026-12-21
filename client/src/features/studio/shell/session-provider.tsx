import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Take } from "@barz/shared";
import { useTransport } from "@/shared/audio/transport-context";
import { decodedFileQuery } from "@/shared/audio/use-decoded";
import {
  EMPTY_LANE_MIX,
  LaneMixContext,
  laneAudible,
  toggleMute,
  toggleSolo,
  type LaneId,
  type LaneMix,
  type LaneMixValue,
} from "@/shared/studio/lane-mix";
import type { LiveTake } from "@/shared/studio/live-take";
import { BeatDownbeatsContext } from "@/shared/studio/bar-clock-context";
import { useStudio } from "@/shared/studio/studio-context";
import {
  StudioSessionContext,
  type PreparedSession,
  type RecordingControl,
  type StudioSessionValue,
} from "@/shared/studio/studio-session";
import { beatAnalysisQuery, beatQuery, songTakesQuery } from "../api/studio-api";
import { useStudioBeat } from "../api/use-studio-beat";
import { lanePlayback } from "../lib/timeline-layout";

export const BEAT_SOURCE_ID = "studio-beat";

interface WantedSource {
  readonly id: string;
  readonly lane: LaneId;
  readonly file_id: string;
  readonly offset_seconds: number;
}

function wantedSources(beatFileId: string | null, takes: readonly Take[]): WantedSource[] {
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
  ];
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

// The song's session on the shell transport: the beat and each lane's playing take, decoded the
// first time anything plays and kept in step with the takes after that; lane mute and solo.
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
  const loaded = useRef(new Map<string, string>());

  const beatId = studio.song.beat?.id ?? null;
  const analysis = useQuery({ ...beatAnalysisQuery(beatId ?? ""), enabled: beatId !== null });
  const downbeats = beatId === null ? null : (analysis.data?.analysis?.grid.downbeats_ms ?? null);
  const beatFileId = beat?.files.sync_id ?? null;
  const takeItems = takes.data?.items;
  const wanted = useMemo(() => wantedSources(beatFileId, takeItems ?? []), [beatFileId, takeItems]);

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
          gain: 1,
          muted: !laneAudible(mix, source.lane),
        });
        loaded.current.set(source.id, sourceKey(source));
      });
      return { beat_seconds: beatSeconds };
    },
    [queryClient, transport, mix],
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
      transport.setMuted(source.id, !laneAudible(mix, source.lane));
    }
  }, [mix, wanted, transport]);

  const laneMix = useMemo<LaneMixValue>(
    () => ({
      mix,
      toggleMute: (lane) => {
        setMix((current) => toggleMute(current, lane));
      },
      toggleSolo: (lane) => {
        setMix((current) => toggleSolo(current, lane));
      },
    }),
    [mix],
  );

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
        return load(wantedSources(beatDetail?.files.sync_id ?? null, takeList.items));
      },
      recording: recording !== null,
      setRecording,
      stopRecording: () => {
        recording?.stop();
      },
      setLiveTake: liveTakes.set,
      subscribeLiveTake: liveTakes.subscribe,
      getLiveTake: liveTakes.get,
    }),
    [load, beatId, queryClient, studio.song_id, recording, setRecording, liveTakes],
  );

  return (
    <StudioSessionContext value={session}>
      <LaneMixContext value={laneMix}>
        <BeatDownbeatsContext value={downbeats}>{children}</BeatDownbeatsContext>
      </LaneMixContext>
    </StudioSessionContext>
  );
}
