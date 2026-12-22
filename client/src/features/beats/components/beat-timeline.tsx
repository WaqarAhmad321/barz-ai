import { useQuery } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { useState } from "react";
import type { BeatAnalysis, BeatDetail } from "@barz/shared";
import { formatClock } from "@/shared/audio/musical-time";
import { PeaksWaveform, type WaveformState } from "@/shared/audio/peaks-waveform";
import {
  useTransport,
  useTransportPosition,
  useTransportState,
} from "@/shared/audio/transport-context";
import { resumeAudioContext } from "@/shared/audio/audio-context";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { peaksQuery } from "../api/beats-keys";
import { useBeatPlayer } from "../api/use-beat-player";

const SECTION_SHADE = { low: "bg-raised", mid: "bg-selection", high: "bg-ink/20" } as const;

function percent(ms: number, durationMs: number): string {
  return `${String(Math.min(100, (ms / Math.max(1, durationMs)) * 100))}%`;
}

export function BeatTimeline({
  beat,
  analysis,
}: {
  beat: BeatDetail;
  analysis: BeatAnalysis | null;
}) {
  const transport = useTransport();
  const { status } = useTransportState();
  const position = useTransportPosition();
  const [clickOn, setClickOn] = useState(false);
  const grid = analysis?.grid ?? null;
  const player = useBeatPlayer(beat.files.sync_id, grid, clickOn);
  const peaks = useQuery({
    ...peaksQuery(beat.files.peaks_id ?? ""),
    enabled: beat.files.peaks_id !== null,
  });
  const durationMs = beat.duration_ms ?? 0;
  const state: WaveformState =
    peaks.data !== undefined
      ? { kind: "ready", peaks: peaks.data }
      : peaks.isError
        ? { kind: "error", onRetry: () => void peaks.refetch() }
        : beat.status === "processing"
          ? { kind: "processing", label: "Processing the beat" }
          : { kind: "loading" };

  async function togglePlay() {
    if (status === "playing") {
      transport.pause();
      return;
    }
    await resumeAudioContext();
    await transport.play();
  }

  return (
    <section aria-label="Beat player" className="grid gap-2">
      <div className="relative">
        <PeaksWaveform
          label={`${beat.title} waveform`}
          state={state}
          height={120}
          positionSeconds={position}
          bpm={beat.bpm}
          onSeek={(seconds) => {
            transport.seek(seconds);
          }}
        />
        {grid !== null && (
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {grid.downbeats_ms.map((ms, index) => (
              <div
                key={ms}
                className="absolute top-0 h-full border-l border-ink/40"
                style={{ left: percent(ms, durationMs) }}
              >
                <span className="ml-0.5 type-label text-ink-soft">{index + 1}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {analysis !== null && grid !== null && analysis.sections.length > 0 && (
        <div aria-label="Sections" className="relative h-6 overflow-hidden rounded-sm">
          {analysis.sections.map((section) => {
            const start = grid.downbeats_ms[section.start_measure - 1] ?? 0;
            const end = grid.downbeats_ms[section.end_measure] ?? durationMs;
            return (
              <div
                key={`${String(section.start_measure)}-${section.group}`}
                className={cn(
                  "absolute top-0 flex h-full items-center px-1 type-label text-ink",
                  SECTION_SHADE[section.energy_level],
                )}
                style={{
                  left: percent(start, durationMs),
                  width: percent(end - start, durationMs),
                }}
                title={`${section.group}: measures ${String(section.start_measure)}–${String(section.end_measure)}, ${section.energy_level} energy`}
              >
                {section.group}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!player.ready}
          aria-label={status === "playing" ? "Pause" : "Play"}
          onClick={() => {
            void togglePlay();
          }}
        >
          {status === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}
          {status === "playing" ? "Pause" : player.loading ? "Loading…" : "Play"}
        </Button>
        <span className="type-data text-ink">
          {formatClock(position)} / {formatClock(durationMs / 1000)}
        </span>
        <label className="flex items-center gap-2 type-body text-ink">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={clickOn}
            disabled={grid === null}
            onChange={(event) => {
              setClickOn(event.target.checked);
            }}
          />
          Click on the grid
        </label>
        {player.error && (
          <span className="type-label text-danger">The audio couldn&apos;t load.</span>
        )}
      </div>
    </section>
  );
}
