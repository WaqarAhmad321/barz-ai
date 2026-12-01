import {
  DUCK_MODES,
  MASTER_TARGETS,
  MIX_BOUNDS,
  MONO_BASS_OPTIONS,
  OUTPUT_RATES,
  type Mix,
  type MixPatch,
  type MixPresets,
  type Render,
} from "@barz/shared";
import { Knob } from "@/shared/ui/knob";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Slider } from "@/shared/ui/slider";
import { Toggle } from "@/shared/ui/toggle";

const DUCK_LABELS: Record<(typeof DUCK_MODES)[number], string> = {
  off: "No ducking",
  presence: "Duck the vocal range",
  full: "Duck the whole beat",
};
const TARGET_LABELS: Record<(typeof MASTER_TARGETS)[number], string> = {
  streaming: "Streaming (−14 LUFS)",
  apple: "Apple Music (−16 LUFS)",
  loud: "Loud (−11 LUFS)",
  club: "Club (−9 LUFS)",
  custom: "Custom",
};
const STEP_DB = 0.5;

const fixed = (digits: number) => (value: number) => value.toFixed(digits);

export function BeatStrip({
  mix,
  onEdit,
}: {
  readonly mix: Mix;
  readonly onEdit: (patch: MixPatch) => void;
}) {
  const { beat } = mix;
  return (
    <section
      aria-label="Beat track"
      className="grid w-60 shrink-0 gap-3 rounded-md border border-line bg-surface p-3"
    >
      <span className="type-label text-ink">Beat</span>
      <div className="grid gap-1">
        <span className="type-data text-ink-soft">
          Trim {beat.gain_trim_db.toFixed(1)} dB{beat.auto_level ? " · auto level" : ""}
        </span>
        <Slider
          thumbLabels={["Beat trim"]}
          min={MIX_BOUNDS.beat_gain_trim_db.min}
          max={MIX_BOUNDS.beat_gain_trim_db.max}
          step={STEP_DB}
          value={[beat.gain_trim_db]}
          onValueChange={([value]) => {
            if (value !== undefined) onEdit({ beat: { gain_trim_db: value } });
          }}
        />
      </div>
      <Select
        value={beat.duck.mode}
        onValueChange={(value) => {
          const mode = DUCK_MODES.find((item) => item === value);
          if (mode !== undefined) onEdit({ beat: { duck: { mode } } });
        }}
      >
        <SelectTrigger aria-label="Ducking">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DUCK_MODES.map((mode) => (
            <SelectItem key={mode} value={mode}>
              {DUCK_LABELS[mode]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        <Knob
          dense
          label="Duck depth"
          value={beat.duck.depth_db}
          min={MIX_BOUNDS.duck_depth_db.min}
          max={MIX_BOUNDS.duck_depth_db.max}
          step={STEP_DB}
          defaultValue={3}
          format={(value) => `${value.toFixed(1)} dB`}
          onValueChange={(value) => {
            onEdit({ beat: { duck: { depth_db: value } } });
          }}
        />
        <Toggle
          aria-label="Mute the beat"
          pressed={beat.mute}
          onPressedChange={(mute) => {
            onEdit({ beat: { mute } });
          }}
        >
          M
        </Toggle>
      </div>
    </section>
  );
}

export function MasterSection({
  mix,
  presets,
  lastMaster,
  onEdit,
}: {
  readonly mix: Mix;
  readonly presets: MixPresets;
  readonly lastMaster: Render | null;
  readonly onEdit: (patch: MixPatch) => void;
}) {
  const { master } = mix;
  const result = lastMaster?.master_result ?? null;
  const knob = (
    key: "tilt_db" | "low_db" | "air_db" | "glue" | "width",
    label: string,
    bound: { min: number; max: number },
    step: number,
  ) => (
    <Knob
      dense
      label={label}
      value={master[key]}
      min={bound.min}
      max={bound.max}
      step={step}
      defaultValue={key === "glue" ? 30 : 0}
      format={fixed(step < 1 ? 1 : 0)}
      onValueChange={(value) => {
        onEdit({ master: { [key]: value } });
      }}
    />
  );
  return (
    <section
      aria-label="Master"
      className="grid w-80 shrink-0 gap-3 rounded-md border border-line bg-surface p-3"
    >
      <span className="type-label text-ink">Master</span>
      <Select
        value={master.target}
        onValueChange={(value) => {
          const target = MASTER_TARGETS.find((item) => item === value);
          if (target !== undefined) onEdit({ master: { target } });
        }}
      >
        <SelectTrigger aria-label="Loudness target">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {presets.targets.map((target) => (
            <SelectItem key={target.id} value={target.id}>
              {TARGET_LABELS[target.id]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="type-data text-ink-soft">
        {master.lufs.toFixed(1)} LUFS · ceiling {master.ceiling_dbtp.toFixed(1)} dBTP
      </p>
      {master.target === "custom" && (
        <div className="flex gap-2">
          <Knob
            dense
            label="Loudness"
            value={master.lufs}
            min={MIX_BOUNDS.master_lufs.min}
            max={MIX_BOUNDS.master_lufs.max}
            step={STEP_DB}
            defaultValue={-14}
            format={fixed(1)}
            onValueChange={(lufs) => {
              onEdit({ master: { lufs } });
            }}
          />
          <Knob
            dense
            label="Ceiling"
            value={master.ceiling_dbtp}
            min={MIX_BOUNDS.master_ceiling_dbtp.min}
            max={MIX_BOUNDS.master_ceiling_dbtp.max}
            step={0.1}
            defaultValue={-1}
            format={fixed(1)}
            onValueChange={(ceiling_dbtp) => {
              onEdit({ master: { ceiling_dbtp } });
            }}
          />
        </div>
      )}
      <div className="grid grid-cols-5 gap-2">
        {knob("tilt_db", "Tilt", MIX_BOUNDS.master_shelf_db, 0.1)}
        {knob("low_db", "Low end", MIX_BOUNDS.master_shelf_db, 0.1)}
        {knob("air_db", "Air", MIX_BOUNDS.master_shelf_db, 0.1)}
        {knob("glue", "Glue", MIX_BOUNDS.master_glue, 1)}
        {knob("width", "Width", MIX_BOUNDS.master_width, 1)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select
          value={master.mono_bass_hz}
          onValueChange={(value) => {
            const mono = MONO_BASS_OPTIONS.find((item) => item === value);
            if (mono !== undefined) onEdit({ master: { mono_bass_hz: mono } });
          }}
        >
          <SelectTrigger aria-label="Mono bass">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MONO_BASS_OPTIONS.map((option) => (
              <SelectItem key={option} value={option}>
                {option === "off" ? "Stereo bass" : `Mono below ${option} Hz`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={String(master.output_rate)}
          onValueChange={(value) => {
            const rate = OUTPUT_RATES.find((item) => String(item) === value);
            if (rate !== undefined) onEdit({ master: { output_rate: rate } });
          }}
        >
          <SelectTrigger aria-label="Output rate">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OUTPUT_RATES.map((rate) => (
              <SelectItem key={rate} value={String(rate)}>
                {(rate / 1000).toFixed(1)} kHz
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {result !== null && (
        <dl className="grid grid-cols-2 gap-x-3 type-data">
          <dt className="text-ink-soft">Loudness</dt>
          <dd>{result.achieved_lufs === null ? "–" : `${result.achieved_lufs.toFixed(1)} LUFS`}</dd>
          <dt className="text-ink-soft">True peak</dt>
          <dd>
            {result.true_peak_dbtp === null ? "–" : `${result.true_peak_dbtp.toFixed(1)} dBTP`}
          </dd>
          <dt className="text-ink-soft">Peak to loudness</dt>
          <dd>
            {(lastMaster?.measurements?.plr_db ?? null) === null
              ? "–"
              : `${(lastMaster?.measurements?.plr_db ?? 0).toFixed(1)} dB`}
          </dd>
          <dt className="text-ink-soft">Target</dt>
          <dd>{result.target_reached ? "Reached" : "Not reached cleanly"}</dd>
        </dl>
      )}
    </section>
  );
}
