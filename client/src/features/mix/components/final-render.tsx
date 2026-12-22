import { Pause, Play, Repeat, Sparkles } from "lucide-react";
import { useEffect } from "react";
import type { Render } from "@barz/shared";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { AbToggle } from "@/shared/ui/ab-toggle";
import { Button } from "@/shared/ui/button";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";
import { useComparePlayer } from "../api/use-compare-player";
import { levelMatchText } from "../lib/level-match";
import { renderStageText } from "../lib/render-status";

const PERCENT = 100;
const LABELS = { a: "Before", b: "After" } as const;

export function RenderProgress({
  render,
  name,
}: {
  readonly render: Render;
  readonly name: string;
}) {
  const running = render.status === "running";
  const stage = renderStageText(render);
  return (
    <div className="grid gap-1">
      <span className="flex justify-between gap-3 type-data text-ink-soft">
        <span>
          {name}: {stage}
        </span>
        {running && <span>{render.progress}%</span>}
      </span>
      <div
        role="progressbar"
        aria-label={`${name}: ${stage}`}
        aria-valuemin={0}
        aria-valuemax={PERCENT}
        {...(running ? { "aria-valuenow": render.progress } : {})}
        className="relative h-1.5 overflow-hidden rounded-full bg-raised"
      >
        {running ? (
          <div
            className="absolute inset-0 origin-left rounded-full bg-ink transition-transform duration-state"
            style={{ transform: `scaleX(${String(render.progress / PERCENT)})` }}
          />
        ) : (
          <div className="absolute inset-0 animate-pulse rounded-full bg-ink-faint motion-reduce:animate-none" />
        )}
      </div>
    </div>
  );
}

function pendingLabel(item: Render): string {
  if (item.kind === "master") return "Master";
  if (item.range !== null) return "Preview";
  return item.variant === "bypass" ? "Full mix, before" : "Full mix";
}

// The rendered files: what the export and the release use, with their own before and after.
export function FinalRender({
  before,
  after,
  hearingPrevious,
  pending,
  failed,
  requesting,
  masterPending,
  autoPreview,
  onAutoPreviewChange,
  onPreview,
  onMaster,
  onCompareMaster,
}: {
  readonly before: Render | null;
  readonly after: Render | null;
  readonly hearingPrevious: boolean;
  readonly pending: readonly Render[];
  readonly failed: Render | null;
  readonly requesting: boolean;
  readonly masterPending: boolean;
  readonly autoPreview: boolean;
  readonly onAutoPreviewChange: (on: boolean) => void;
  readonly onPreview: () => void;
  readonly onMaster: () => void;
  // Loads the mix against its master; null until both are rendered.
  readonly onCompareMaster: (() => void) | null;
}) {
  const transport = useTransport();
  const shellPlaying = useTransportState().status === "playing";
  const player = useComparePlayer(before, after);

  // One player at a time: the studio's transport starting pauses the rendered files.
  useEffect(() => {
    if (shellPlaying && player.playing) player.pause();
  }, [shellPlaying, player]);

  const playPause = () => {
    if (player.playing) {
      player.pause();
      return;
    }
    transport.pause();
    void player.play();
  };

  return (
    <section
      aria-labelledby="final-render-title"
      className="mt-6 grid gap-3 rounded-md border border-line p-3 md:p-4"
    >
      <div className="grid gap-1">
        <h2 id="final-render-title" className="type-heading text-ink">
          Final render
        </h2>
        <p className="type-label text-ink-soft">
          The full-quality file for the export and the release, with every effect and the loudness
          target. You don't need it to hear your changes.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={requesting} onClick={onPreview}>
          Preview
        </Button>
        <Button variant="secondary" disabled={masterPending} onClick={onMaster}>
          <Sparkles aria-hidden />
          Master
        </Button>
        {onCompareMaster !== null && (
          <Button variant="ghost" onClick={onCompareMaster}>
            Compare mix and master
          </Button>
        )}
        <div className="flex items-center gap-2">
          <Switch id="auto-preview" checked={autoPreview} onCheckedChange={onAutoPreviewChange} />
          <Label htmlFor="auto-preview">Preview after every change</Label>
        </div>
      </div>
      <div aria-live="polite" className="grid gap-2">
        {pending.map((item) => (
          <RenderProgress key={item.id} render={item} name={pendingLabel(item)} />
        ))}
        {failed !== null && (
          <span role="alert" className="type-body text-danger">
            {failed.error?.detail ?? "The render failed."}{" "}
            <Button variant="link" onClick={onPreview}>
              Retry
            </Button>
          </span>
        )}
      </div>
      {player.ready && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={playPause}>
            {player.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            {player.playing ? "Pause" : "Play"}
          </Button>
          <AbToggle
            value={player.side}
            onValueChange={player.choose}
            labels={LABELS}
            matchLoudness={{
              checked: player.matchLoudness,
              onCheckedChange: player.setMatchLoudness,
            }}
            offsetText={
              player.matchLoudness
                ? levelMatchText(player.match, LABELS)
                : "Unmatched: louder side may sound better"
            }
          />
          <Button
            variant="ghost"
            aria-pressed={player.loop}
            onClick={() => {
              player.setLoop(!player.loop);
            }}
          >
            <Repeat aria-hidden />
            Loop
          </Button>
          {hearingPrevious && (
            <span className="type-data text-ink-soft">You're hearing the previous render</span>
          )}
        </div>
      )}
    </section>
  );
}
