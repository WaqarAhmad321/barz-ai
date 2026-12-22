import { RefreshCw, Trash2 } from "lucide-react";
import { MACROS, type MixPresets, type MixTrack, type Take, type TrackPatch } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Knob } from "@/shared/ui/knob";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";
import { ROLE_LABELS } from "../lib/console-strips";

const FOLLOW_STYLE = "style";
const MACRO_BASELINE = 50;

export interface TrackStripProps {
  readonly track: MixTrack;
  readonly name: string;
  readonly presets: MixPresets;
  // Other ready takes of this role that the mix doesn't use.
  readonly swaps: readonly Take[];
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onEdit: (patch: TrackPatch) => void;
  readonly onRerunAuto: () => void;
  readonly onRemove: () => void;
}

export function TrackStrip({
  track,
  name,
  presets,
  swaps,
  selected,
  onSelect,
  onEdit,
  onRerunAuto,
  onRemove,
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
          Take deleted. {swaps.length > 0 ? "Pick another take or remove" : "Remove"} this track to
          keep mixing.
        </p>
      )}
      {swaps.length > 0 && (
        <Select
          value={track.take_id}
          onValueChange={(take_id) => {
            onEdit({ take_id });
          }}
        >
          <SelectTrigger aria-label={`${name}: swap the take`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={track.take_id}>{name}</SelectItem>
            {swaps.map((take) => (
              <SelectItem key={take.id} value={take.id}>
                {take.name}
                {take.is_best ? " · starred" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
          <div key={macro} className="grid justify-items-center gap-0.5">
            <span className="type-label" aria-hidden>
              {label[macro] ?? macro}
            </span>
            <Knob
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
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id={`render-mute-${track.id}`}
          checked={track.mute}
          onCheckedChange={(mute) => {
            onEdit({ mute });
          }}
        />
        <Label htmlFor={`render-mute-${track.id}`}>Leave out of the render</Label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="dense" onClick={onRerunAuto}>
          <RefreshCw aria-hidden />
          Re-run auto
        </Button>
      </div>
    </section>
  );
}
