import { Knob } from "@/shared/ui/knob";
import { Switch } from "@/shared/ui/switch";
import { HEADPHONE_MAX_DB, HEADPHONE_OFF_DB, headphoneText } from "../lib/headphone-mix";
import type { ProSettings } from "../lib/pro-settings";
import { MODULE_LABEL_CLASS, ProModule } from "./pro-module";

type Headphones = ProSettings["headphones"];

const REVERB_MAX = 100;
const REVERB_STEP = 5;

function LabelledKnob({
  label,
  name,
  value,
  min = HEADPHONE_OFF_DB,
  max = HEADPHONE_MAX_DB,
  step = 1,
  format = headphoneText,
  disabled = false,
  onChange,
}: {
  label: string;
  name: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format?: (value: number) => string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <Knob
        dense
        label={name}
        value={value}
        min={min}
        max={max}
        step={step}
        defaultValue={0}
        format={format}
        disabled={disabled}
        onValueChange={onChange}
      />
      <span className={MODULE_LABEL_CLASS} aria-hidden>
        {label}
      </span>
    </div>
  );
}

// What the artist hears while recording. None of it changes the recorded file.
export function HeadphoneControls({
  mix,
  onMix,
  listening,
  onListen,
  delayMs,
  wireless,
}: {
  mix: Headphones;
  onMix: (mix: Headphones) => void;
  listening: boolean;
  onListen: (on: boolean) => void;
  // How late the artist hears their own voice, or null until a microphone is open.
  delayMs: number | null;
  wireless: boolean;
}) {
  return (
    <ProModule
      title="Headphones"
      action={
        <label className="flex items-center gap-2 type-data text-ink-soft">
          Hear myself
          <Switch aria-label="Hear myself" checked={listening} onCheckedChange={onListen} />
        </label>
      }
    >
      <div className="grid grid-cols-4 gap-1">
        <LabelledKnob
          label="Beat"
          name="Beat in the headphones"
          value={mix.beat_db}
          onChange={(beat_db) => {
            onMix({ ...mix, beat_db });
          }}
        />
        <LabelledKnob
          label="Click"
          name="Click in the headphones"
          value={mix.click_db}
          onChange={(click_db) => {
            onMix({ ...mix, click_db });
          }}
        />
        <LabelledKnob
          label="Voice"
          name="My voice in the headphones"
          value={mix.voice_db}
          disabled={!listening}
          onChange={(voice_db) => {
            onMix({ ...mix, voice_db });
          }}
        />
        <LabelledKnob
          label="Reverb"
          name="Reverb in the headphones"
          value={mix.reverb}
          min={0}
          max={REVERB_MAX}
          step={REVERB_STEP}
          format={(value) => (value === 0 ? "Off" : `${String(value)}%`)}
          disabled={!listening}
          onChange={(reverb) => {
            onMix({ ...mix, reverb });
          }}
        />
      </div>
      <p className="type-data text-ink-soft">
        {listening && wireless ? (
          <span className="text-warning">Bluetooth adds delay: use a wire to hear yourself.</span>
        ) : listening ? (
          <>
            Wear headphones, or it howls.
            {delayMs !== null && ` You hear yourself about ${String(delayMs)} ms late.`}
          </>
        ) : (
          "Only what you hear: the recording never changes. Bluetooth adds delay."
        )}
      </p>
    </ProModule>
  );
}
