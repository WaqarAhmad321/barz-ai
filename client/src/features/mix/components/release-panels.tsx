import { CircleCheck, Copy, Download, History, Pause, Play, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Mix, MixPresets, Render } from "@barz/shared";
import { formatDuration } from "@/shared/audio/musical-time";
import { PeaksWaveform } from "@/shared/audio/peaks-waveform";
import { usePeaks } from "@/shared/audio/use-peaks";
import { clientConfig } from "@/shared/config";
import { cn } from "@/shared/lib/utils";
import { AbToggle } from "@/shared/ui/ab-toggle";
import { Button } from "@/shared/ui/button";
import { JobProgress, type JobStep } from "@/shared/ui/job-progress";
import { Label } from "@/shared/ui/label";
import { RadioGroup, RadioGroupItem } from "@/shared/ui/radio-group";
import { downloadUrl } from "../api/mix-api";
import type { useComparePlayer } from "../api/use-compare-player";
import { levelMatchText } from "../lib/level-match";
import {
  EXPORT_FORMATS,
  NAMED_TARGETS,
  TARGET_WORDS,
  exportFileName,
  lufsText,
  masterLoudnessWords,
  signed,
  summaryRows,
  type ExportFormat,
  type SummaryFacts,
} from "../lib/release";
import { renderStageText } from "../lib/render-status";

const MS_PER_SECOND = 1000;
const PERCENT = 100;

export const MASTER_PANEL_ID = "release-master";

function Panel({
  id,
  title,
  children,
  className,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      className={cn(
        "flex flex-col gap-4 rounded-md border border-line bg-page p-4 md:p-5",
        className,
      )}
    >
      <h2 id={`${id}-heading`} className="type-title text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Player = ReturnType<typeof useComparePlayer>;

// The big listen player: the master, switchable to the mix at matched loudness.
export function ListenPanel({
  master,
  mix,
  player,
}: {
  readonly master: Render | null;
  readonly mix: Render | null;
  readonly player: Player;
}) {
  const peaks = usePeaks(master?.files.peaks ?? mix?.files.peaks ?? null);
  const lengthSeconds = (master?.duration_ms ?? mix?.duration_ms ?? 0) / MS_PER_SECOND;
  if (master === null) {
    return (
      <Panel id="release-listen" title="Listen">
        <p className="type-body text-ink-soft">
          Nothing to hear yet. Pick a loudness target and master the song: the master plays here,
          next to the mix it came from.
        </p>
      </Panel>
    );
  }
  return (
    <Panel id="release-listen" title="Listen">
      <div className="flex items-center gap-4">
        <button
          type="button"
          aria-label={player.playing ? "Pause" : "Play"}
          disabled={!player.ready}
          onClick={() => {
            if (player.playing) player.pause();
            else void player.play();
          }}
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-ink text-page transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {player.playing ? (
            <Pause className="size-6" aria-hidden />
          ) : (
            <Play className="size-6" aria-hidden />
          )}
        </button>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="type-heading text-ink">
            {player.side === "b" || mix === null ? "The master" : "The mix, before mastering"}
          </p>
          <p className="type-data text-ink-soft">
            {formatDuration(player.position)} / {formatDuration(lengthSeconds)}
            {master.target !== null && ` · ${TARGET_WORDS[master.target].label}`}
          </p>
        </div>
      </div>
      <PeaksWaveform
        label="Master waveform"
        state={peaks}
        height={120}
        positionSeconds={player.position}
        onSeek={(seconds) => {
          player.seek(seconds);
        }}
      />
      {mix !== null && (
        <AbToggle
          value={player.side}
          onValueChange={player.choose}
          label="Compare the mix and the master"
          labels={{ a: "Mix", b: "Master" }}
          matchLoudness={{
            checked: player.matchLoudness,
            onCheckedChange: player.setMatchLoudness,
          }}
          offsetText={
            player.ready
              ? player.matchLoudness
                ? levelMatchText(player.match, { a: "Mix", b: "Master" })
                : "Unmatched: the louder side may sound better"
              : null
          }
        />
      )}
    </Panel>
  );
}

const MASTER_STEPS: readonly JobStep[] = [
  { id: "queued", label: "Waiting" },
  { id: "stems", label: "Cleaning vocals" },
  { id: "mix", label: "Mixing" },
  { id: "master", label: "Mastering" },
];

function MasterProgress({ render, onRetry }: { render: Render; onRetry: () => void }) {
  const failed = render.status === "failed";
  return (
    <JobProgress
      steps={MASTER_STEPS}
      currentStepId={render.status === "queued" ? "queued" : (render.stage ?? "stems")}
      status={failed ? "failed" : "running"}
      fraction={render.status === "running" ? render.progress / PERCENT : null}
      detail={failed ? (render.error?.detail ?? "The master didn't render.") : null}
      onRetry={onRetry}
      startedAt={Date.parse(render.created_at)}
    />
  );
}

// Target choice, "Master the song", its progress and the loudness it reached.
export function MasterPanel({
  mix,
  presets,
  master,
  inFlight,
  mixLufs,
  saving,
  onTarget,
  onMaster,
}: {
  readonly mix: Mix;
  readonly presets: MixPresets;
  readonly master: Render | null;
  readonly inFlight: Render | null;
  readonly mixLufs: number | null;
  readonly saving: boolean;
  readonly onTarget: (target: Mix["master"]["target"]) => void;
  readonly onMaster: () => void;
}) {
  const current = mix.master.target;
  const targets = presets.targets.filter(
    (target) =>
      NAMED_TARGETS.some((named) => named === target.id) ||
      (target.id === "custom" && current === "custom"),
  );
  const running = inFlight !== null && inFlight.status !== "failed";
  const result = master?.master_result ?? null;
  const words = result === null ? null : masterLoudnessWords(result);
  return (
    <Panel id={MASTER_PANEL_ID} title="Master">
      <RadioGroup
        value={current}
        aria-label="Loudness target"
        disabled={saving || running}
        onValueChange={(value) => {
          const chosen = targets.find((target) => target.id === value);
          if (chosen !== undefined) onTarget(chosen.id);
        }}
        className="grid gap-2 sm:grid-cols-2"
      >
        {targets.map((target) => {
          const words = TARGET_WORDS[target.id];
          const id = `target-${target.id}`;
          return (
            <div
              key={target.id}
              className={cn(
                "flex items-start gap-3 rounded-sm border p-3",
                current === target.id ? "border-ink bg-surface" : "border-line",
              )}
            >
              <RadioGroupItem id={id} value={target.id} className="mt-0.5" />
              <Label htmlFor={id} className="flex flex-col items-start gap-0.5">
                <span className="type-ui text-ink">
                  {words.label}
                  {target.lufs !== null && (
                    <span className="type-data text-ink-soft"> · {lufsText(target.lufs)}</span>
                  )}
                </span>
                <span className="type-body text-ink-soft">{words.line}</span>
              </Label>
            </div>
          );
        })}
      </RadioGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={master === null ? "primary" : "secondary"}
          disabled={running}
          onClick={onMaster}
        >
          <Sparkles aria-hidden />
          {master === null ? "Master the song" : "Master again"}
        </Button>
        {master?.settings_changed === true && !running && (
          <p role="status" className="type-body text-warning">
            The target changed since this master. Master again to hear it.
          </p>
        )}
      </div>
      <div aria-live="polite">
        {inFlight !== null && <MasterProgress render={inFlight} onRetry={onMaster} />}
      </div>
      {result !== null && words !== null && (
        <section aria-label="Loudness" className="grid gap-2 border-t border-line pt-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="type-label text-ink-faint">Loudness</dt>
            <dd className="type-data text-ink">
              {words.loudness} · target {lufsText(result.target_lufs)}
            </dd>
            <dt className="type-label text-ink-faint">True peak</dt>
            <dd className="type-data text-ink">
              {result.true_peak_dbtp === null ? "–" : `${signed(result.true_peak_dbtp)} dBTP`} ·
              ceiling {signed(result.ceiling_dbtp)} dBTP
            </dd>
            {mixLufs !== null && (
              <>
                <dt className="type-label text-ink-faint">The mix</dt>
                <dd className="type-data text-ink">{lufsText(mixLufs)} before mastering</dd>
              </>
            )}
          </dl>
          <p className={cn("type-body", words.ok ? "text-ink" : "text-warning")}>
            {words.ok && <CircleCheck className="mr-1.5 inline size-4 text-success" aria-hidden />}
            {words.verdict}
          </p>
          <p className="type-body text-ink-soft">{words.peak}</p>
        </section>
      )}
    </Panel>
  );
}

function ExportRow({
  format,
  label,
  title,
  ready,
  inFlight,
  canRender,
  onRender,
}: {
  readonly format: ExportFormat;
  readonly label: string;
  readonly title: string;
  readonly ready: Render | null;
  readonly inFlight: Render | null;
  readonly canRender: boolean;
  readonly onRender: (format: ExportFormat) => void;
}) {
  const short = format === "mp3_320" ? "MP3" : "WAV";
  const busy = inFlight !== null && inFlight.status !== "failed";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="type-ui text-ink">{label}</span>
        <span className="truncate type-data text-ink-soft">{exportFileName(title, format)}</span>
      </div>
      {busy ? (
        <span aria-live="polite" className="type-data text-ink-soft">
          {renderStageText(inFlight)}
        </span>
      ) : ready !== null ? (
        <Button variant="secondary" asChild>
          <a href={downloadUrl(clientConfig.apiBaseUrl, ready.id)} download>
            <Download aria-hidden />
            Download {short}
          </a>
        </Button>
      ) : (
        <Button
          variant="secondary"
          disabled={!canRender}
          onClick={() => {
            onRender(format);
          }}
        >
          Make the {short}
        </Button>
      )}
    </li>
  );
}

export function ExportPanel({
  title,
  artist,
  hasMaster,
  ready,
  inFlight,
  onRender,
  onHistory,
}: {
  readonly title: string;
  readonly artist: string | null;
  readonly hasMaster: boolean;
  readonly ready: (format: ExportFormat) => Render | null;
  readonly inFlight: (format: ExportFormat) => Render | null;
  readonly onRender: (format: ExportFormat) => void;
  readonly onHistory: () => void;
}) {
  return (
    <Panel id="release-export" title="Export">
      {hasMaster ? (
        <ul>
          {EXPORT_FORMATS.map((format) => (
            <ExportRow
              key={format.id}
              format={format.id}
              label={format.label}
              title={title}
              ready={ready(format.id)}
              inFlight={inFlight(format.id)}
              canRender={hasMaster}
              onRender={onRender}
            />
          ))}
        </ul>
      ) : (
        <p className="type-body text-ink-soft">Master the song first; then it downloads here.</p>
      )}
      <p className="type-body text-ink-soft">
        {artist === null ? (
          <>
            The files carry the title “{title}”.{" "}
            <Link to="/profile" className="text-ink underline underline-offset-4">
              Add your artist name
            </Link>{" "}
            to tag them with it too.
          </>
        ) : (
          <>
            The files carry the title “{title}” and the artist “{artist}”.
          </>
        )}
      </p>
      <Button variant="ghost" className="self-start" onClick={onHistory}>
        <History aria-hidden />
        All masters
      </Button>
    </Panel>
  );
}

export function FinishPanel({
  songId,
  finished,
  saving,
  onFinish,
}: {
  readonly songId: string;
  readonly finished: boolean;
  readonly saving: boolean;
  readonly onFinish: () => void;
}) {
  return (
    <Panel id="release-finish" title="Finish">
      {finished ? (
        <>
          <p className="flex items-center gap-2 type-body text-ink">
            <CircleCheck className="size-4 text-success" aria-hidden />
            This song is finished.
          </p>
          <Button variant="ghost" className="self-start" asChild>
            <Link to={`/songs/${encodeURIComponent(songId)}/history`}>
              <History aria-hidden />
              See its versions
            </Link>
          </Button>
        </>
      ) : (
        <>
          <p className="type-body text-ink-soft">
            Marking it finished saves a version called Finished, so these lyrics stay with this
            master.
          </p>
          <Button variant="secondary" className="self-start" disabled={saving} onClick={onFinish}>
            <CircleCheck aria-hidden />
            Mark as finished
          </Button>
        </>
      )}
    </Panel>
  );
}

export function SummaryCard({
  facts,
  onCopy,
}: {
  readonly facts: SummaryFacts;
  readonly onCopy: () => void;
}) {
  return (
    <Panel id="release-summary" title="Share">
      <div className="flex flex-col gap-3 rounded-sm border border-line bg-surface p-4">
        <p className="type-heading text-ink">{facts.title}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
          {summaryRows(facts).map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <dt className="type-label text-ink-faint">{label}</dt>
              <dd className="type-data text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Button variant="ghost" className="self-start" onClick={onCopy}>
        <Copy aria-hidden />
        Copy the summary
      </Button>
    </Panel>
  );
}
