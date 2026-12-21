import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MIX_BOUNDS, type Mix, type MixPatch, type TrackPatch } from "@barz/shared";
import { useTransportState } from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { useConsoleSlot } from "@/shared/studio/console-slot";
import { MAX_LANE_VOLUME, laneAudible, laneVolume, useLaneMix } from "@/shared/studio/lane-mix";
import { useStudioSession, type MeterPoint } from "@/shared/studio/studio-session";
import { Button } from "@/shared/ui/button";
import { Knob } from "@/shared/ui/knob";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import { Slider } from "@/shared/ui/slider";
import { Toggle } from "@/shared/ui/toggle";
import { ROLE_LABELS, chainChips, type ConsoleStrip } from "../lib/console-strips";
import { faderText } from "../lib/fader";
import { METER_FLOOR_DB, fallTo, meterFraction, meterText, peakDb } from "../lib/meter";
import type { ChainStageId } from "../lib/stage-registry";

const METER_FFT_SIZE = 1024;
const MS_PER_SECOND = 1000;
const GAIN_STEP_DB = 0.5;
const VOLUME_STEP = 0.01;
const PERCENT = 100;
const CHIPS_PER_STRIP = 1;
const MASTER_ID = "master";

// A level meter on the shell transport: listens to the point's post-fader output while the
// transport plays and paints straight to the DOM, so a frame never re-renders React.
function LevelMeter({
  point,
  label,
  className,
}: {
  readonly point: MeterPoint;
  readonly label: string;
  readonly className?: string;
}) {
  const session = useStudioSession();
  const { status } = useTransportState();
  const tap = status === "playing" ? session.meterTap(point) : null;
  const meter = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const paint = (db: number) => {
      meter.current?.setAttribute("aria-valuenow", String(Math.round(db)));
      if (fill.current !== null)
        fill.current.style.transform = `scaleY(${String(meterFraction(db))})`;
      if (readout.current !== null) readout.current.textContent = meterText(db);
    };
    if (tap === null) {
      paint(METER_FLOOR_DB);
      return;
    }
    const analyser = tap.context.createAnalyser();
    analyser.fftSize = METER_FFT_SIZE;
    tap.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let shown = METER_FLOOR_DB;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      analyser.getFloatTimeDomainData(samples);
      shown = fallTo(shown, peakDb(samples), (now - last) / MS_PER_SECOND);
      last = now;
      paint(shown);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      tap.disconnect(analyser);
      paint(METER_FLOOR_DB);
    };
  }, [tap]);

  return (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <div
        ref={meter}
        role="meter"
        aria-label={`${label} level`}
        aria-valuemin={METER_FLOOR_DB}
        aria-valuemax={0}
        aria-valuenow={METER_FLOOR_DB}
        aria-valuetext="dB peak"
        className="relative w-2 flex-1 overflow-hidden rounded-full bg-raised"
      >
        <div
          ref={fill}
          className="absolute inset-0 origin-bottom bg-ink-soft"
          style={{ transform: "scaleY(0)" }}
        />
      </div>
      <span ref={readout} aria-hidden className="type-data text-ink-faint">
        −∞
      </span>
    </div>
  );
}

function MuteSolo({ strip }: { readonly strip: ConsoleStrip }) {
  const lanes = useLaneMix();
  const name =
    strip.kind === "track" && strip.shares_lane
      ? `the ${ROLE_LABELS[strip.lane]} lane`
      : strip.label;
  return (
    <div className="flex items-center gap-1">
      <Toggle
        look="plain"
        className="size-8 border-line px-0"
        aria-label={`Mute ${name}`}
        pressed={lanes.mix.muted.includes(strip.lane)}
        onPressedChange={() => {
          lanes.toggleMute(strip.lane);
        }}
      >
        M
      </Toggle>
      <Toggle
        look="plain"
        className="size-8 border-line px-0"
        aria-label={`Solo ${name}`}
        pressed={lanes.mix.soloed.includes(strip.lane)}
        onPressedChange={() => {
          lanes.toggleSolo(strip.lane);
        }}
      >
        S
      </Toggle>
    </div>
  );
}

function StripFader({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}) {
  return (
    <Slider
      orientation="vertical"
      thumbLabels={[`${label} fader`]}
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={([next]) => {
        if (next !== undefined) onChange(next);
      }}
    />
  );
}

export interface ConsoleActions {
  readonly selectedTrackId: string | null;
  readonly nameOf: (takeId: string) => string;
  readonly onSelectTrack: (trackId: string) => void;
  readonly onOpenStage: (trackId: string, stage: ChainStageId | null) => void;
  readonly onEditTrack: (trackId: string, patch: TrackPatch) => void;
  readonly onEditMix: (patch: MixPatch) => void;
  readonly beat: Pick<Mix["beat"], "gain_trim_db" | "auto_level">;
}

function StripBody({
  strip,
  actions,
}: {
  readonly strip: ConsoleStrip;
  readonly actions: ConsoleActions;
}) {
  const lanes = useLaneMix();
  const silent = !laneAudible(lanes.mix, strip.lane);
  const fader = (() => {
    switch (strip.kind) {
      case "beat":
        return {
          value: actions.beat.gain_trim_db,
          min: MIX_BOUNDS.beat_gain_trim_db.min,
          max: MIX_BOUNDS.beat_gain_trim_db.max,
          step: GAIN_STEP_DB,
          text: `Trim ${actions.beat.gain_trim_db.toFixed(1)} dB${actions.beat.auto_level ? " · auto level" : ""}`,
          onChange: (gain_trim_db: number) => {
            actions.onEditMix({ beat: { gain_trim_db } });
          },
        };
      case "track":
        return {
          value: strip.track.gain_trim_db,
          min: MIX_BOUNDS.track_gain_trim_db.min,
          max: MIX_BOUNDS.track_gain_trim_db.max,
          step: GAIN_STEP_DB,
          text: faderText(strip.track),
          onChange: (gain_trim_db: number) => {
            actions.onEditTrack(strip.track.id, { gain_trim_db });
          },
        };
      case "stem": {
        const volume = laneVolume(lanes.mix, strip.lane);
        return {
          value: volume,
          min: 0,
          max: MAX_LANE_VOLUME,
          step: VOLUME_STEP,
          text: `Volume ${String(Math.round(volume * PERCENT))}%`,
          onChange: (next: number) => {
            lanes.setVolume(strip.lane, next);
          },
        };
      }
    }
  })();
  const chips = strip.kind === "track" ? chainChips(strip.track, CHIPS_PER_STRIP) : null;
  return (
    <div className={cn("flex h-full flex-col gap-2", silent && "opacity-45")}>
      <div className="grid min-w-0">
        {strip.kind === "track" ? (
          <button
            type="button"
            aria-pressed={actions.selectedTrackId === strip.track.id}
            className="truncate text-left type-label text-ink hover:underline"
            onClick={() => {
              actions.onSelectTrack(strip.track.id);
            }}
          >
            {strip.label}
          </button>
        ) : (
          <span className="truncate type-label text-ink">{strip.label}</span>
        )}
        <span className="truncate type-data text-ink-faint">
          {strip.kind === "track"
            ? `${actions.nameOf(strip.track.take_id)}${strip.shares_lane ? ` · ${ROLE_LABELS[strip.lane]} lane` : ""}`
            : strip.kind === "beat"
              ? "Beat bus"
              : "Open split"}
        </span>
      </div>
      {chips !== null && strip.kind === "track" && (
        <ul aria-label={`${strip.label} effects`} className="flex min-w-0 gap-1">
          {chips.shown.map((entry) => (
            <li key={entry.id} className="min-w-0">
              <button
                type="button"
                className="block max-w-full truncate rounded-xs border border-line px-1.5 type-data text-ink-soft hover:bg-raised hover:text-ink"
                onClick={() => {
                  actions.onOpenStage(strip.track.id, entry.id);
                }}
              >
                {entry.title}
              </button>
            </li>
          ))}
          <li className="shrink-0">
            <button
              type="button"
              aria-label={`${chips.more > 0 ? `+${String(chips.more)} more effects` : "Rack"} for ${strip.label}`}
              className="rounded-xs border border-dashed border-line px-1.5 type-data text-ink-soft hover:bg-raised hover:text-ink"
              onClick={() => {
                actions.onOpenStage(strip.track.id, null);
              }}
            >
              {chips.more > 0 ? `+${String(chips.more)}` : "Rack"}
            </button>
          </li>
        </ul>
      )}
      <div className="flex min-h-0 flex-1 justify-center gap-3">
        {strip.kind === "track" && !strip.on_transport ? (
          <p className="w-12 self-center text-center type-data text-ink-faint">
            Plays in the render, not on the timeline
          </p>
        ) : (
          <LevelMeter point={strip.lane} label={strip.label} />
        )}
        <StripFader label={strip.label} {...fader} />
      </div>
      <span title={fader.text} className="truncate type-data text-ink-soft">
        {fader.text}
      </span>
      <div className="flex items-center justify-between gap-1">
        {strip.kind === "track" ? (
          <Knob
            dense
            label={`${strip.label} pan`}
            value={strip.track.pan}
            min={MIX_BOUNDS.pan.min}
            max={MIX_BOUNDS.pan.max}
            step={1}
            defaultValue={0}
            format={(value) =>
              value === 0 ? "C" : `${value < 0 ? "L" : "R"}${String(Math.abs(Math.round(value)))}`
            }
            onValueChange={(value) => {
              actions.onEditTrack(strip.track.id, { pan: Math.round(value) });
            }}
          />
        ) : (
          <span />
        )}
        <MuteSolo strip={strip} />
      </div>
    </div>
  );
}

function StripFrame({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section
      aria-label={`${label} strip`}
      className="flex w-44 shrink-0 flex-col rounded-md border border-line bg-surface p-2"
    >
      {children}
    </section>
  );
}

// The master section: the transport's output meter, the mix's loudness and the render.
export function MasterSection({
  loudness,
  children,
}: {
  readonly loudness: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex h-full gap-3">
      <LevelMeter point={MASTER_ID} label="Master" />
      <div className="grid min-w-0 content-start gap-2">
        <span className="type-label text-ink">Master</span>
        <span className="type-data text-ink-soft">{loudness}</span>
        {children}
      </div>
    </div>
  );
}

export interface ConsoleProps {
  readonly strips: readonly ConsoleStrip[];
  readonly actions: ConsoleActions;
  readonly master: ReactNode;
  readonly onHide: () => void;
}

// The console docked above the timeline (wide screens): every strip side by side, then the
// master section.
export function DockedConsole({ strips, actions, master, onHide }: ConsoleProps) {
  const slot = useConsoleSlot();
  const { setShown } = slot;
  useEffect(() => {
    setShown(true);
    return () => {
      setShown(false);
    };
  }, [setShown]);
  if (slot.mount === null) return null;
  return createPortal(
    <section
      aria-label="Console"
      className="flex h-[20rem] flex-col border-t border-line bg-page motion-safe:animate-in motion-safe:slide-in-from-bottom-8 motion-safe:duration-200"
    >
      <header className="flex h-9 shrink-0 items-center gap-3 px-4">
        <h2 className="type-ui text-ink">Console</h2>
        <span className="type-data text-ink-faint">
          {strips.length} {strips.length === 1 ? "strip" : "strips"} · faders, meters, mute and solo
        </span>
        <Button variant="ghost" size="dense" className="ml-auto" onClick={onHide}>
          <ChevronDown aria-hidden />
          Hide the console
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-4 pb-3">
        {strips.map((strip) => (
          <StripFrame key={strip.id} label={strip.label}>
            <StripBody strip={strip} actions={actions} />
          </StripFrame>
        ))}
        <section
          aria-label="Master section"
          className="ml-auto flex w-64 shrink-0 flex-col rounded-md border border-line bg-surface p-2"
        >
          {master}
        </section>
      </div>
    </section>,
    slot.mount,
  );
}

// On a phone the console is a sheet showing one strip at a time, picked from a list.
export function ConsoleSheet({
  open,
  onOpenChange,
  strips,
  actions,
  master,
}: Omit<ConsoleProps, "onHide"> & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [picked, setPicked] = useState<string>(strips[0]?.id ?? MASTER_ID);
  const strip = strips.find((item) => item.id === picked) ?? null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="h-[min(80svh,560px)] gap-3 p-4"
        aria-describedby={undefined}
      >
        <SheetTitle>Console</SheetTitle>
        <Select value={strip === null ? MASTER_ID : strip.id} onValueChange={setPicked}>
          <SelectTrigger aria-label="Strip">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {strips.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.label}
              </SelectItem>
            ))}
            <SelectItem value={MASTER_ID}>Master</SelectItem>
          </SelectContent>
        </Select>
        <section
          aria-label={strip === null ? "Master section" : `${strip.label} strip`}
          className="flex min-h-0 flex-1 flex-col rounded-md border border-line bg-surface p-3"
        >
          {strip === null ? master : <StripBody strip={strip} actions={actions} />}
        </section>
      </SheetContent>
    </Sheet>
  );
}
