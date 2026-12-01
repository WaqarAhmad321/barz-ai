import { RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { MACROS, MIX_BOUNDS, type MixPresets, type MixTrack, type TrackPatch } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { faderText } from "../lib/fader";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Knob } from "@/shared/ui/knob";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Slider } from "@/shared/ui/slider";
import { Toggle } from "@/shared/ui/toggle";

const ROLE_LABELS: Record<MixTrack["role"], string> = {
  main: "Main",
  double: "Double",
  adlib: "Ad-lib",
};
const FOLLOW_STYLE = "style";
const MACRO_BASELINE = 50;
const GAIN_STEP_DB = 0.5;

export interface TrackStripProps {
  readonly track: MixTrack;
  readonly name: string;
  readonly presets: MixPresets;
  readonly selected: boolean;
  readonly soloed: boolean;
  readonly onSelect: () => void;
  readonly onSolo: () => void;
  readonly onEdit: (patch: TrackPatch) => void;
  readonly onRerunAuto: () => void;
  readonly onRemove: () => void;
  readonly onAdvanced: () => void;
}

export function TrackStrip({
  track,
  name,
  presets,
  selected,
  soloed,
  onSelect,
  onSolo,
  onEdit,
  onRerunAuto,
  onRemove,
  onAdvanced,
}: TrackStripProps) {
  const preset = presets.presets.find((item) => item.id === (track.preset ?? undefined));
  const label = presets.macros.reduce<Record<string, string>>(
    (names, macro) => ({ ...names, [macro.id]: macro.name }),
    {},
  );
  return (
    <section
      aria-label={`${name} track`}
      className={cn(
        "grid w-72 shrink-0 gap-3 rounded-md border border-line bg-surface p-3",
        selected && "outline-2 outline-ring",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" className="grid text-left" onClick={onSelect} aria-pressed={selected}>
          <span className="type-label text-ink">{name}</span>
          <span className="flex flex-wrap gap-1">
            <Badge variant="neutral">{ROLE_LABELS[track.role]}</Badge>
            {track.auto.status === "waiting" && (
              <Badge variant="outline">Waiting for analysis: preset defaults in use</Badge>
            )}
          </span>
        </button>
        <Button variant="ghost" size="icon-dense" aria-label={`Remove ${name}`} onClick={onRemove}>
          <Trash2 aria-hidden />
        </Button>
      </div>
      {track.take_missing && (
        <p role="status" className="type-body text-danger">
          Take deleted. Remove this track to keep mixing.
        </p>
      )}
      <Select
        value={track.preset ?? FOLLOW_STYLE}
        onValueChange={(value) => {
          const chosen = presets.presets.find((item) => item.id === value);
          onEdit({ preset: chosen === undefined ? null : chosen.id });
        }}
      >
        <SelectTrigger aria-label={`${name} preset`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={FOLLOW_STYLE}>Follow the song style</SelectItem>
          {presets.presets.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid grid-cols-4 gap-2">
        {MACROS.map((macro) => (
          <Knob
            key={macro}
            dense
            label={label[macro] ?? macro}
            value={track.macros[macro]}
            min={0}
            max={100}
            step={1}
            defaultValue={preset?.macro_defaults[macro] ?? MACRO_BASELINE}
            format={(value) => String(Math.round(value))}
            onValueChange={(value) => {
              onEdit({ macros: { [macro]: Math.round(value) } });
            }}
          />
        ))}
      </div>
      <div className="grid gap-1">
        <span className="type-data text-ink-soft">{faderText(track)}</span>
        <Slider
          thumbLabels={[`${name} trim`]}
          min={MIX_BOUNDS.track_gain_trim_db.min}
          max={MIX_BOUNDS.track_gain_trim_db.max}
          step={GAIN_STEP_DB}
          value={[track.gain_trim_db]}
          onValueChange={([value]) => {
            if (value !== undefined) onEdit({ gain_trim_db: value });
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Knob
          dense
          label="Pan"
          value={track.pan}
          min={MIX_BOUNDS.pan.min}
          max={MIX_BOUNDS.pan.max}
          step={1}
          defaultValue={0}
          format={(value) =>
            value === 0 ? "C" : `${value < 0 ? "L" : "R"}${String(Math.abs(Math.round(value)))}`
          }
          onValueChange={(value) => {
            onEdit({ pan: Math.round(value) });
          }}
        />
        <Toggle
          aria-label={`Mute ${name}`}
          pressed={track.mute}
          onPressedChange={(mute) => {
            onEdit({ mute });
          }}
        >
          M
        </Toggle>
        <Toggle aria-label={`Solo ${name}`} pressed={soloed} onPressedChange={onSolo}>
          S
        </Toggle>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="dense" onClick={onRerunAuto}>
          <RefreshCw aria-hidden />
          Re-run auto
        </Button>
        <Button variant="ghost" size="dense" onClick={onAdvanced}>
          <SlidersHorizontal aria-hidden />
          Advanced
        </Button>
      </div>
    </section>
  );
}
