import { RotateCcw } from "lucide-react";
import {
  BYPASSABLE_STAGES,
  CHAIN_STAGES,
  controlPatch,
  type Mix,
  type MixPresets,
  type MixTrack,
  type TrackPatch,
} from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { Switch } from "@/shared/ui/switch";

const STAGES = CHAIN_STAGES.filter((stage) => stage !== "conform");

const STAGE_NAMES: Record<(typeof STAGES)[number], string> = {
  input: "Input level",
  hum: "Hum removal",
  denoise: "Noise reduction",
  high_pass: "High-pass",
  plosive: "Plosive control",
  breath: "Breath control",
  gate: "Gate",
  eq_corrective: "Corrective EQ",
  compressor: "Compression",
  parallel: "Parallel compression",
  eq_tone: "Tone EQ",
  de_ess: "De-esser",
  color: "Color",
  saturation: "Saturation",
  double: "Doubler",
  output: "Safety limiter",
};

function numberFrom(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

export function AdvancedDrawer({
  track,
  name,
  presets,
  onClose,
  onEdit,
}: {
  readonly track: MixTrack | null;
  readonly name: string;
  readonly presets: MixPresets;
  readonly onClose: () => void;
  readonly onEdit: (patch: TrackPatch) => void;
}) {
  return (
    <Sheet
      open={track !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Advanced: {name}</SheetTitle>
          <SheetDescription>
            Every stage of the chain in order. A value you set here overrides the preset, macros and
            auto.
          </SheetDescription>
        </SheetHeader>
        {track !== null && (
          <ol className="grid gap-4 px-4 pb-4">
            {STAGES.map((stage) => {
              const label = STAGE_NAMES[stage];
              const bypassStage = BYPASSABLE_STAGES.find((item) => item === stage);
              const params = track.plan[stage]?.params ?? {};
              const bounds = presets.chain_bounds[stage] ?? {};
              const overrides: Record<string, unknown> =
                (track.overrides as Record<string, Record<string, unknown> | undefined>)[stage] ??
                {};
              return (
                <li key={stage} className="grid gap-2 rounded-md border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-label text-ink">{label}</span>
                    {bypassStage !== undefined && (
                      <Switch
                        aria-label={`${label} on`}
                        checked={track.bypass[bypassStage] !== true}
                        onCheckedChange={(on) => {
                          onEdit({ bypass: { [stage]: !on } });
                        }}
                      />
                    )}
                  </div>
                  {Object.entries(bounds).map(([param, bound]) => {
                    const id = `${track.id}-${stage}-${param}`;
                    const current = numberFrom(params[param]);
                    const overridden = param in overrides;
                    return (
                      <div
                        key={param}
                        className="grid grid-cols-[1fr_7rem_2rem] items-center gap-2"
                      >
                        <Label htmlFor={id} className="type-body">
                          {param.replaceAll("_", " ")} {bound.unit === "" ? "" : `(${bound.unit})`}
                          {overridden && <span className="text-accent"> · Override</span>}
                        </Label>
                        <Input
                          id={id}
                          type="number"
                          min={bound.min}
                          max={bound.max}
                          step="any"
                          defaultValue={current ?? ""}
                          key={`${id}-${String(current)}`}
                          onBlur={(event) => {
                            const value = Number(event.currentTarget.value);
                            if (event.currentTarget.value === "" || !Number.isFinite(value)) return;
                            if (value < bound.min || value > bound.max || value === current) return;
                            onEdit({ overrides: { [stage]: { [param]: value } } });
                          }}
                        />
                        {overridden ? (
                          <Button
                            variant="ghost"
                            size="icon-dense"
                            aria-label={`Reset ${param.replaceAll("_", " ")}`}
                            onClick={() => {
                              onEdit({ overrides: { [stage]: { [param]: null } } });
                            }}
                          >
                            <RotateCcw aria-hidden />
                          </Button>
                        ) : (
                          <span />
                        )}
                      </div>
                    );
                  })}
                </li>
              );
            })}
          </ol>
        )}
      </SheetContent>
    </Sheet>
  );
}

const GROUPS = [
  { group: "measured", title: "What we measured" },
  { group: "done", title: "What we did" },
  { group: "suggestion", title: "Try this" },
] as const;

export function FeedbackDrawer({
  open,
  mix,
  onClose,
  onApply,
  onRefresh,
  refreshing,
}: {
  readonly open: boolean;
  readonly mix: Mix;
  readonly onClose: () => void;
  readonly onApply: (patch: NonNullable<ReturnType<typeof controlPatch>>) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
}) {
  const { feedback } = mix;
  const trackIds = mix.tracks.map((track) => track.id);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Engineer notes</SheetTitle>
          <SheetDescription>
            {feedback.status === "generating"
              ? "Writing notes for the latest render…"
              : feedback.status === "none"
                ? "Notes appear after a full mix or a master."
                : feedback.ai_notes === "unavailable"
                  ? "AI notes are unavailable right now; the measurements below still hold."
                  : "From the latest full mix or master."}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-4">
          {GROUPS.map(({ group, title }) => {
            const items = feedback.items.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-label={title} className="grid gap-2">
                <h3 className="type-label text-ink">{title}</h3>
                <ul className="grid gap-2">
                  {items.map((item, index) => {
                    const patch =
                      item.control === null
                        ? null
                        : controlPatch(item.control.path, item.control.value, trackIds);
                    return (
                      <li key={`${item.code}-${String(index)}`} className="grid gap-1 type-body">
                        <span className="text-ink">{item.text}</span>
                        {item.before !== null && item.after !== null && (
                          <span className="type-data text-ink-soft">
                            {item.before.toFixed(1)} → {item.after.toFixed(1)}
                          </span>
                        )}
                        {patch !== null && (
                          <Button
                            size="dense"
                            variant="secondary"
                            className="justify-self-start"
                            onClick={() => {
                              onApply(patch);
                            }}
                          >
                            Apply
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <Button variant="secondary" disabled={refreshing} onClick={onRefresh}>
            Refresh the notes
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
