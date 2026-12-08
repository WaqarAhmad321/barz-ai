import { useId } from "react";
import type { Mix, MixPatch, MixTrack, Render, TrackPatch } from "@barz/shared";
import { Label } from "@/shared/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Switch } from "@/shared/ui/switch";
import {
  MIX_EFFECTS,
  PAN_SPEC,
  mixPatchAt,
  valueAt,
  type MixControl,
  type MixEffectEntry,
} from "../lib/mix-effect-registry";
import { EffectCard, FamilyLegend, ParamKnob, type CardToggle } from "./effect-card";

type EditMix = (patch: MixPatch) => void;

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function ControlView({
  entry,
  control,
  mix,
  onEdit,
}: {
  readonly entry: MixEffectEntry;
  readonly control: MixControl;
  readonly mix: Mix;
  readonly onEdit: EditMix;
}) {
  const id = useId();
  const set = (value: unknown) => {
    const patch = mixPatchAt(control.path, value);
    if (patch !== null) onEdit(patch);
  };
  const current = valueAt(mix, control.path);
  switch (control.kind) {
    case "knob":
      return (
        <ParamKnob
          spec={control.spec}
          name={`${entry.title} ${control.spec.label.toLowerCase()}`}
          value={numberOrNull(current)}
          source={null}
          disabled={control.activeWhen !== undefined && !control.activeWhen(mix)}
          onChange={set}
        />
      );
    case "choice": {
      const index = control.options.findIndex((option) => option.value === current);
      return (
        <div className="grid min-w-40 flex-1 gap-1">
          <span className="type-label">{control.label}</span>
          <Select
            value={index === -1 ? "" : String(index)}
            onValueChange={(chosen) => {
              const option = control.options[Number(chosen)];
              if (option !== undefined) set(option.value);
            }}
          >
            <SelectTrigger aria-label={`${entry.title} ${control.label.toLowerCase()}`}>
              <SelectValue placeholder="Off" />
            </SelectTrigger>
            <SelectContent>
              {control.options.map((option, at) => (
                <SelectItem key={option.label} value={String(at)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }
    case "switch":
      return (
        <div className="flex items-center gap-2 self-center">
          <Switch id={id} checked={current === true} onCheckedChange={set} />
          <Label htmlFor={id}>{control.label}</Label>
        </div>
      );
  }
}

function MasterReadouts({ lastMaster }: { readonly lastMaster: Render | null }) {
  const result = lastMaster?.master_result ?? null;
  if (result === null) {
    return <p className="type-label">Render a master to see what it reached.</p>;
  }
  const plr = lastMaster?.measurements?.plr_db ?? null;
  return (
    <dl className="grid grid-cols-2 gap-x-3 type-data">
      <dt className="text-ink-soft">Loudness</dt>
      <dd>{result.achieved_lufs === null ? "–" : `${result.achieved_lufs.toFixed(1)} LUFS`}</dd>
      <dt className="text-ink-soft">True peak</dt>
      <dd>{result.true_peak_dbtp === null ? "–" : `${result.true_peak_dbtp.toFixed(1)} dBTP`}</dd>
      <dt className="text-ink-soft">Peak to loudness</dt>
      <dd>{plr === null ? "–" : `${plr.toFixed(1)} dB`}</dd>
      <dt className="text-ink-soft">Target</dt>
      <dd>{result.target_reached ? "Reached" : "Not reached cleanly"}</dd>
    </dl>
  );
}

function MixEffectCard({
  entry,
  mix,
  names,
  lastMaster,
  onEditMix,
  onEditTrack,
}: {
  readonly entry: MixEffectEntry;
  readonly mix: Mix;
  readonly names: (track: MixTrack) => string;
  readonly lastMaster: Render | null;
  readonly onEditMix: EditMix;
  readonly onEditTrack: (trackId: string, patch: TrackPatch) => void;
}) {
  const { toggle } = entry;
  const cardToggle: CardToggle =
    toggle === undefined
      ? { kind: "none" }
      : toggle === "locked"
        ? { kind: "locked" }
        : {
            kind: "switch",
            on: valueAt(mix, toggle.path) !== toggle.off,
            onChange: (on) => {
              const patch = mixPatchAt(toggle.path, on ? toggle.on : toggle.off);
              if (patch !== null) onEditMix(patch);
            },
          };
  return (
    <EffectCard
      title={entry.title}
      description={entry.description}
      family={entry.family}
      toggle={cardToggle}
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-3">
        {entry.trackPans === true &&
          mix.tracks.map((track) => (
            <ParamKnob
              key={track.id}
              spec={{ ...PAN_SPEC, label: names(track) }}
              name={`${names(track)} pan`}
              value={track.pan}
              source={null}
              onChange={(pan) => {
                onEditTrack(track.id, { pan: Math.round(pan) });
              }}
            />
          ))}
        {entry.controls.map((control) => (
          <ControlView
            key={control.path.join(".")}
            entry={entry}
            control={control}
            mix={mix}
            onEdit={onEditMix}
          />
        ))}
      </div>
      {entry.masterReadouts === true && <MasterReadouts lastMaster={lastMaster} />}
    </EffectCard>
  );
}

// The effects that work on the whole song: sends' returns, beat ducking, stereo and the master.
export function MixEffects({
  mix,
  names,
  lastMaster,
  onEditMix,
  onEditTrack,
}: {
  readonly mix: Mix;
  readonly names: (track: MixTrack) => string;
  readonly lastMaster: Render | null;
  readonly onEditMix: EditMix;
  readonly onEditTrack: (trackId: string, patch: TrackPatch) => void;
}) {
  return (
    <section aria-labelledby="mix-effects-title" className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="mix-effects-title" className="type-title">
            Mix effects
          </h2>
          <p className="type-body text-ink-soft">
            Effects on the whole song, after every vocal chain.
          </p>
        </div>
        <FamilyLegend />
      </div>
      <ol aria-label="Mix effects" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {MIX_EFFECTS.map((entry) => (
          <li key={entry.id}>
            <MixEffectCard
              entry={entry}
              mix={mix}
              names={names}
              lastMaster={lastMaster}
              onEditMix={onEditMix}
              onEditTrack={onEditTrack}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
