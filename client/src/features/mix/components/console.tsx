import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MIX_BOUNDS, type Mix, type MixPatch, type TrackPatch } from "@barz/shared";
import { useTransportState } from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { useConsoleSlot } from "@/shared/studio/console-slot";
import { MAX_LANE_VOLUME, laneAudible, laneVolume, useLaneMix } from "@/shared/studio/lane-mix";
import { Button } from "@/shared/ui/button";
import { Fader } from "@/shared/ui/fader";
import { Knob } from "@/shared/ui/knob";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { ResizablePanel, useStoredSize } from "@/shared/ui/resizable-panel";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import { Toggle } from "@/shared/ui/toggle";
import { ROLE_LABELS, chainChips, type ConsoleStrip } from "../lib/console-strips";
import { MASTER_ID } from "../live";
import { faderText } from "../lib/fader";
import { METER_FLOOR_DB, fallTo, meterFraction, meterText, peakDb } from "../lib/meter";
import type { ChainStageId } from "../lib/stage-registry";

const METER_FFT_SIZE = 1024;
const MS_PER_SECOND = 1000;
const PERCENT = 100;
const CONSOLE_HEIGHT_KEY = "barz:console-height";
const DEFAULT_CONSOLE_PX = 340;
const MIN_CONSOLE_PX = 240;
// The studio's bars and a strip of the page always stay on screen above and below the console.
const STUDIO_CHROME_PX = 260;
// A short console drops the chips and the level text, so the fader keeps its travel.
const HIDE_WHEN_SHORT = "[@container(max-height:14rem)]:hidden";
const GAIN_FADER = {
  step: 0.5,
  dragStep: 0.1,
  defaultValue: 0,
  format: (db: number) => `${db.toFixed(1)} dB`,
};
const VOLUME_FADER = {
  step: 0.05,
  dragStep: 0.01,
  defaultValue: 1,
  format: (volume: number) => `${String(Math.round(volume * PERCENT))}%`,
};
const CHIPS_PER_STRIP = 1;

// A level meter: listens to a post-fader output while the transport plays and paints straight to the DOM, so a frame never re-renders React.
function LevelMeter({
  node,
  alsoNode = null,
  label,
  className,
}: {
  readonly node: AudioNode | null;
  // Heard together with the first: the master is the live mix plus what the transport plays.
  readonly alsoNode?: AudioNode | null;
  readonly label: string;
  readonly className?: string;
}) {
  const playing = useTransportState().status === "playing";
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
    const taps = [node, alsoNode].filter((tap) => tap !== null);
    const [first] = taps;
    if (!playing || first === undefined) {
      paint(METER_FLOOR_DB);
      return;
    }
    const analyser = first.context.createAnalyser();
    analyser.fftSize = METER_FFT_SIZE;
    for (const tap of taps) tap.connect(analyser);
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
      for (const tap of taps) tap.disconnect(analyser);
      paint(METER_FLOOR_DB);
    };
  }, [node, alsoNode, playing]);

  return (
    <div className={cn("flex w-10 flex-col items-center gap-1", className)}>
      <div
        ref={meter}
        role="meter"
        aria-label={`${label} level`}
        aria-valuemin={METER_FLOOR_DB}
        aria-valuemax={0}
        aria-valuenow={METER_FLOOR_DB}
        aria-valuetext="dB peak"
        className="relative w-2.5 flex-1 overflow-hidden rounded-full bg-raised"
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

// A mouse click on M or S leaves the focus where it was, so Space goes on playing and pausing.
function keepFocus(event: MouseEvent) {
  event.preventDefault();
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
        onMouseDown={keepFocus}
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
        onMouseDown={keepFocus}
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

export interface ConsoleActions {
  readonly selectedTrackId: string | null;
  readonly nameOf: (takeId: string) => string;
  readonly onSelectTrack: (trackId: string) => void;
  readonly onOpenStage: (trackId: string, stage: ChainStageId | null) => void;
  readonly onEditTrack: (trackId: string, patch: TrackPatch) => void;
  readonly onEditMix: (patch: MixPatch) => void;
  // What the strip's meter listens to: the live mix, or the transport for an open stem.
  readonly meterNode: (strip: ConsoleStrip) => AudioNode | null;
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
          ...GAIN_FADER,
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
          ...GAIN_FADER,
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
          ...VOLUME_FADER,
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
    <div className={cn("flex h-full gap-2", silent && "opacity-45")}>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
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
          <ul
            aria-label={`${strip.label} effects`}
            className={cn("flex min-w-0 flex-wrap gap-1", HIDE_WHEN_SHORT)}
          >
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
        <span title={fader.text} className={cn("type-data text-ink-soft", HIDE_WHEN_SHORT)}>
          {fader.text}
        </span>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-1">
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
      <div className="flex shrink-0 gap-1">
        <LevelMeter node={actions.meterNode(strip)} label={strip.label} />
        <Fader
          label={`${strip.label} fader`}
          value={fader.value}
          min={fader.min}
          max={fader.max}
          step={fader.step}
          dragStep={fader.dragStep}
          defaultValue={fader.defaultValue}
          format={fader.format}
          onValueChange={fader.onChange}
        />
      </div>
    </div>
  );
}

function StripFrame({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section
      aria-label={`${label} strip`}
      className="flex max-w-64 min-w-48 flex-1 flex-col rounded-md border border-line bg-surface p-2"
    >
      {children}
    </section>
  );
}

// The master section: the output meter, the mix's loudness and the render.
export function MasterSection({
  liveNode,
  transportNode,
  loudness,
  children,
}: {
  readonly liveNode: AudioNode | null;
  readonly transportNode: AudioNode | null;
  readonly loudness: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex h-full gap-3">
      <LevelMeter
        node={liveNode ?? transportNode}
        alsoNode={liveNode === null ? null : transportNode}
        label="Master"
      />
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
  // The Original and Mixed switch, in the header.
  readonly compare: ReactNode;
  readonly onHide: () => void;
}

// The console docked above the timeline (wide screens): every strip side by side, then the
// master section.
export function DockedConsole({ strips, actions, master, compare, onHide }: ConsoleProps) {
  const slot = useConsoleSlot();
  const { setShown } = slot;
  const [height, setHeight] = useStoredSize(CONSOLE_HEIGHT_KEY, DEFAULT_CONSOLE_PX);
  useEffect(() => {
    setShown(true);
    return () => {
      setShown(false);
    };
  }, [setShown]);
  if (slot.mount === null) return null;
  return createPortal(
    <ResizablePanel
      label="Console"
      resizeLabel="Resize the console"
      edge="top"
      size={height}
      defaultSize={DEFAULT_CONSOLE_PX}
      min={MIN_CONSOLE_PX}
      max={() => window.innerHeight - STUDIO_CHROME_PX}
      onSizeChange={setHeight}
      className="flex min-h-0 shrink flex-col border-t border-line bg-page motion-safe:animate-in motion-safe:slide-in-from-bottom-8 motion-safe:duration-200"
    >
      <header className="flex h-12 shrink-0 items-center gap-3 px-4">
        <h2 className="type-ui text-ink">Console</h2>
        {compare}
        <span className="hidden truncate type-data text-ink-faint lg:inline">
          {strips.length} {strips.length === 1 ? "strip" : "strips"} · faders, meters, mute and solo
        </span>
        <Button variant="ghost" size="dense" className="ml-auto" onClick={onHide}>
          <ChevronDown aria-hidden />
          Hide the console
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-4 pb-3 [container-type:size]">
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
    </ResizablePanel>,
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
}: Omit<ConsoleProps, "onHide" | "compare"> & {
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
