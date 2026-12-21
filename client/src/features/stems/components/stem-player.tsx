import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ExternalLink, Music, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { STEM_NAMES, type StemName, type StemSplit, type Take } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { formatDuration } from "@/shared/audio/musical-time";
import { PeaksWaveform } from "@/shared/audio/peaks-waveform";
import { useTransport, useTransportPosition } from "@/shared/audio/transport-context";
import { usePeaks } from "@/shared/audio/use-peaks";
import { cn } from "@/shared/lib/utils";
import {
  MAX_LANE_VOLUME,
  laneAudible,
  laneVolume,
  stemLaneId,
  useLaneMix,
} from "@/shared/studio/lane-mix";
import { splitLayout } from "@/shared/studio/split-layout";
import { STEM_LANE_LOOKS } from "@/shared/studio/stem-lanes";
import { studioPath } from "@/shared/studio/studio-steps";
import { Button } from "@/shared/ui/button";
import { Slider } from "@/shared/ui/slider";
import { beatQuery, cleanTake, makeBeat, stemsKeys, waitForJob } from "../api/stems-api";
import { errorMessage, flowLines, sourceLabel } from "../lib/stems";
import { DeleteSplitButton } from "./delete-split-button";

const MS_PER_SECOND = 1000;
const PERCENT = 100;
const VOLUME_STEP = 0.05;

function MixToggle({
  pressed,
  label,
  letter,
  onPress,
}: {
  pressed: boolean;
  label: string;
  letter: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onPress}
      className={cn(
        "flex size-8 items-center justify-center rounded-xs border type-data text-xs font-semibold",
        pressed ? "border-ink bg-ink text-page" : "border-line text-ink-soft hover:bg-raised",
      )}
    >
      {letter}
    </button>
  );
}

function StemRow({
  name,
  peaksId,
  offsetSeconds,
}: {
  name: StemName;
  peaksId: string;
  offsetSeconds: number;
}) {
  const transport = useTransport();
  const position = useTransportPosition();
  const peaks = usePeaks(peaksId);
  const { mix, toggleMute, toggleSolo, setVolume } = useLaneMix();
  const lane = stemLaneId(name);
  const { label, icon: Icon } = STEM_LANE_LOOKS[name];
  const audible = laneAudible(mix, lane);
  const volume = laneVolume(mix, lane);
  return (
    <li
      className={cn(
        "grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-b border-line py-3 last:border-b-0 md:grid-cols-[120px_1fr_auto_140px]",
        !audible && "opacity-45",
      )}
      data-testid={`stem-${name}`}
      data-audible={audible}
    >
      <span className="flex items-center gap-2 type-ui font-semibold text-ink">
        <Icon className="size-4 text-ink-soft" aria-hidden />
        {label}
      </span>
      <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-1 md:col-start-2">
        <PeaksWaveform
          label={`${label} waveform`}
          state={peaks}
          height={40}
          positionSeconds={Math.max(0, position - offsetSeconds)}
          onSeek={(seconds) => {
            transport.seek(offsetSeconds + seconds);
          }}
        />
      </div>
      <div className="flex gap-1 md:col-start-3 md:row-start-1">
        <MixToggle
          letter="M"
          label={`Mute ${label}`}
          pressed={mix.muted.includes(lane)}
          onPress={() => {
            toggleMute(lane);
          }}
        />
        <MixToggle
          letter="S"
          label={`Solo ${label}`}
          pressed={mix.soloed.includes(lane)}
          onPress={() => {
            toggleSolo(lane);
          }}
        />
      </div>
      <div className="col-span-2 flex items-center gap-2 md:col-span-1 md:col-start-4 md:row-start-1">
        <Slider
          thumbLabels={[`${label} volume`]}
          min={0}
          max={MAX_LANE_VOLUME}
          step={VOLUME_STEP}
          value={[volume]}
          onValueChange={([next]) => {
            if (next !== undefined) {
              setVolume(lane, next);
            }
          }}
        />
        <span className="w-10 text-right type-data text-ink-faint">
          {String(Math.round(volume * PERCENT))}%
        </span>
      </div>
    </li>
  );
}

function BeatLink({ beatId }: { beatId: string }) {
  const beat = useQuery(beatQuery(beatId));
  const status = beat.data?.status;
  return (
    <p className="flex flex-wrap items-center gap-2 type-body text-ink-soft" role="status">
      <Music className="size-4" aria-hidden />
      {status === "processing"
        ? "The instrumental is in your beats, still getting its BPM and key."
        : status === "failed"
          ? "The instrumental reached your beats but couldn't be processed."
          : "The instrumental is in your beat library."}
      <Link to={`/beats/${encodeURIComponent(beatId)}`} className="text-ink underline">
        Open the beat
      </Link>
    </p>
  );
}

function FlowStudy({ split }: { split: StemSplit }) {
  const lines = flowLines(split.flow);
  if (lines === null) {
    return (
      <p className="type-body text-ink-soft">
        The flow study couldn&apos;t read this vocal: it needs a clear rap vocal over a steady
        pulse.
      </p>
    );
  }
  return (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]" aria-label="Flow study">
      {lines.map((line) => (
        <div key={line.label} className="contents">
          <dt className="type-label text-ink-faint">{line.label}</dt>
          <dd className="type-body text-ink">{line.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// The open split (app-ui.md → Studio v2 → Stems page): its four stems on the shell transport
// with mute, solo and volume, and what can be made from them.
export function StemPlayer({
  split,
  songId,
  takes,
  onClose,
}: {
  split: StemSplit;
  songId: string;
  takes: readonly Take[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [showFlow, setShowFlow] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const layout = splitLayout(split, songId, takes);
  const refresh = () => queryClient.invalidateQueries({ queryKey: stemsKeys.all });
  const runJob = (start: (splitId: string) => Promise<{ job: { id: string } }>) => async () => {
    const { job } = await start(split.id);
    await waitForJob(job.id);
  };
  const onActionError = (error: Error) => {
    setProblem(errorMessage(error));
    void refresh();
  };
  const toBeat = useMutation({
    mutationFn: runJob(makeBeat),
    meta: { errorsShownInline: true },
    onMutate: () => {
      setProblem(null);
    },
    onSuccess: refresh,
    onError: onActionError,
  });
  const clean = useMutation({
    mutationFn: runJob(cleanTake),
    meta: { errorsShownInline: true },
    onMutate: () => {
      setProblem(null);
    },
    onSuccess: async () => {
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.takes }),
      ]);
    },
    onError: onActionError,
  });

  if (layout === null) {
    return null;
  }
  const offsetSeconds = layout.stems[0]?.start_seconds ?? 0;
  const tookSong = split.source.song_id;
  const fromTake = split.source.kind === "take";

  return (
    <section
      aria-labelledby="open-split-title"
      className="flex flex-col gap-4 rounded-md border border-line bg-page p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="open-split-title" className="truncate type-heading text-ink">
            {split.title}
          </h2>
          <p className="type-data text-ink-faint">
            {sourceLabel(split, takes)} · {formatDuration((split.duration_ms ?? 0) / MS_PER_SECOND)}{" "}
            · plays on the transport below
          </p>
        </div>
        <Button variant="ghost" size="dense" onClick={onClose}>
          <X aria-hidden />
          Close the stems
        </Button>
      </header>

      <ul aria-label="Stems" className="flex flex-col">
        {STEM_NAMES.map((name) => (
          <StemRow
            key={name}
            name={name}
            peaksId={split.stems?.[name].peaks_file_id ?? ""}
            offsetSeconds={offsetSeconds}
          />
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={toBeat.isPending || split.beat_id !== null}
          onClick={() => {
            toBeat.mutate();
          }}
        >
          <Music aria-hidden />
          {toBeat.isPending ? "Making the beat…" : "Instrumental → beat library"}
        </Button>
        {fromTake && (
          <Button
            variant="secondary"
            disabled={clean.isPending || split.cleaned_take_id !== null}
            onClick={() => {
              clean.mutate();
            }}
          >
            <Sparkles aria-hidden />
            {clean.isPending ? "Cleaning the take…" : "Clean my take"}
          </Button>
        )}
        <Button
          variant="secondary"
          aria-expanded={showFlow}
          onClick={() => {
            setShowFlow((shown) => !shown);
          }}
        >
          <Activity aria-hidden />
          Study the flow
        </Button>
        <DeleteSplitButton split={split} onDeleted={onClose} look="button" />
      </div>

      {split.beat_id !== null && <BeatLink beatId={split.beat_id} />}
      {split.cleaned_take_id !== null && tookSong !== null && (
        <p className="flex flex-wrap items-center gap-2 type-body text-ink-soft" role="status">
          <Sparkles className="size-4" aria-hidden />
          The cleaned take is saved next to the original, which stays as it was.
          <Link
            to={`${studioPath(tookSong, "record")}/takes/${encodeURIComponent(split.cleaned_take_id)}`}
            className="text-ink underline"
          >
            Open the cleaned take
            <ExternalLink className="ml-1 inline size-3" aria-hidden />
          </Link>
        </p>
      )}
      {showFlow && (
        <div id="flow-study" className="rounded-md border border-line bg-surface p-4">
          <FlowStudy split={split} />
        </div>
      )}
      {problem !== null && (
        <p role="alert" className="type-body text-danger">
          {problem}
        </p>
      )}
      <p className="type-label text-ink-faint">{split.rights_note}</p>
    </section>
  );
}
