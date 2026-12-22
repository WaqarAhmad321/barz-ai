import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { Knob } from "@/shared/ui/knob";
import { LevelMeter } from "@/shared/ui/level-meter";
import {
  DEFAULT_FLOOR_DB,
  holdPeak,
  inputLevelText,
  type HeldPeak,
} from "@/shared/ui/level-segments";
import { Toggle } from "@/shared/ui/toggle";
import type { Microphone, VoiceProcessing } from "../api/recorder";
import { signedDb } from "../lib/headphone-mix";
import { INPUT_GAIN_MAX_DB, INPUT_GAIN_MIN_DB, type ProSettings } from "../lib/pro-settings";
import { MODULE_LABEL_CLASS, ProModule } from "./pro-module";

type Input = ProSettings["input"];

const FRAME_MS = 60;
const METER_SEGMENTS = 40;
// Full scale: at or above it the recorded wave is flattened.
const CLIPPED_FROM_DB = -0.1;
const TARGET_DB = { from: -18, to: -6 } as const;
const HZ_PER_KHZ = 1000;

const PROCESSING: readonly { readonly key: keyof VoiceProcessing; readonly label: string }[] = [
  { key: "echo_cancellation", label: "Echo cancel" },
  { key: "noise_suppression", label: "Noise cut" },
  { key: "auto_gain_control", label: "Auto gain" },
];

function percentOfScale(db: number): string {
  return `${String((1 - db / DEFAULT_FLOOR_DB) * 100)}%`;
}

function kiloHertz(hz: number): string {
  return `${String(hz / HZ_PER_KHZ)} kHz`;
}

const SILENT = { level: DEFAULT_FLOOR_DB, held: null as HeldPeak | null, clipped: false };

// The level after the input gain, with the last second's peak held and a clip light that stays on
// until it is pressed.
function InputLevel({ mic }: { mic: Microphone | null }) {
  const [meter, setMeter] = useState(SILENT);

  useEffect(() => {
    if (mic === null) {
      return;
    }
    let last = 0;
    let handle = requestAnimationFrame(function tick(now) {
      if (now - last >= FRAME_MS) {
        last = now;
        const { peakDbfs } = mic.level();
        setMeter((current) => ({
          level: peakDbfs,
          held: holdPeak(current.held, peakDbfs, now),
          clipped: current.clipped || peakDbfs >= CLIPPED_FROM_DB,
        }));
      }
      handle = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [mic]);

  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <LevelMeter
        className="[&>div]:h-4 [&>div]:w-full"
        segments={METER_SEGMENTS}
        levelDb={mic === null ? DEFAULT_FLOOR_DB : meter.level}
        holdDb={mic === null ? null : (meter.held?.db ?? null)}
        clipped={mic !== null && meter.clipped}
        clipLabel="The input clipped"
        onClearClip={() => {
          setMeter((current) => ({ ...current, clipped: false }));
        }}
      />
      {/* As wide as the meter: the clip light and its gap stay outside. */}
      <div className="mr-[30px] px-1" aria-hidden>
        <div className="relative h-1 rounded-full bg-line">
          <span
            className="absolute inset-y-0 rounded-full bg-ink-soft"
            style={{
              left: percentOfScale(TARGET_DB.from),
              right: `calc(100% - ${percentOfScale(TARGET_DB.to)})`,
            }}
          />
        </div>
      </div>
      <p className="flex justify-between gap-2 type-data text-ink-soft">
        <span>Aim for −18 to −6 dB</span>
        <span
          data-testid="input-peak"
          className={cn("whitespace-nowrap", meter.clipped && mic !== null && "text-danger")}
        >
          {mic === null
            ? "No microphone"
            : meter.clipped
              ? "Clipped: turn down"
              : meter.held === null
                ? ""
                : inputLevelText(meter.held.db)}
        </span>
      </p>
    </div>
  );
}

function ProcessingSwitch({
  label,
  asked,
  granted,
  disabled,
  onAsk,
}: {
  label: string;
  asked: boolean;
  // What the browser is really doing; null until a microphone is open.
  granted: boolean | null;
  disabled: boolean;
  onAsk: (on: boolean) => void;
}) {
  const refused = granted !== null && granted !== asked;
  return (
    <Toggle
      className={cn(
        "h-9 gap-1.5 rounded-xs border-control bg-page px-2 text-ink-soft sm:h-7",
        "data-[state=on]:border-ink-soft data-[state=on]:bg-raised data-[state=on]:text-ink",
      )}
      pressed={asked}
      disabled={disabled}
      onPressedChange={onAsk}
    >
      <span className="type-data">{label}</span>
      <span className={cn("type-data", refused && "text-warning")}>
        {granted === null
          ? asked
            ? "on"
            : "off"
          : refused
            ? `stays ${granted ? "on" : "off"}`
            : granted
              ? "on"
              : "off"}
      </span>
    </Toggle>
  );
}

// The input strip: gain, level, the browser's voice processing and what is really being recorded.
export function InputControls({
  mic,
  input,
  onInput,
  latencyText,
  disabled,
}: {
  mic: Microphone | null;
  input: Input;
  onInput: (input: Input) => void;
  latencyText: string;
  disabled: boolean;
}) {
  return (
    <ProModule
      title="Input"
      action={
        <span className="type-data text-ink-soft">
          {input.gain_db === 0
            ? "Gain is recorded"
            : `${signedDb(input.gain_db)} is recorded into the take`}
        </span>
      }
    >
      <div className="flex items-start gap-3">
        <div className="flex w-12 flex-col items-center gap-1">
          <Knob
            dense
            label="Input gain"
            value={input.gain_db}
            min={INPUT_GAIN_MIN_DB}
            max={INPUT_GAIN_MAX_DB}
            step={1}
            defaultValue={0}
            format={signedDb}
            onValueChange={(gain_db) => {
              onInput({ ...input, gain_db });
            }}
          />
          <span className={MODULE_LABEL_CLASS} aria-hidden>
            Gain
          </span>
        </div>
        <div className="grid min-w-0 flex-1 gap-2">
          <InputLevel mic={mic} />
          <div
            role="group"
            aria-label="Browser voice processing"
            className="flex flex-wrap gap-1.5"
          >
            {PROCESSING.map(({ key, label }) => (
              <ProcessingSwitch
                key={key}
                label={label}
                asked={input[key]}
                granted={mic === null ? null : mic.settings[key]}
                disabled={disabled}
                onAsk={(on) => {
                  onInput({ ...input, [key]: on });
                }}
              />
            ))}
          </div>
        </div>
      </div>
      <p
        className="truncate type-data text-ink-soft"
        data-testid="input-facts"
        title={mic === null ? undefined : mic.label}
      >
        {mic === null
          ? "Turn the microphone on to see its real settings."
          : [
              kiloHertz(mic.context.sampleRate),
              mic.settings.channel_count === 1
                ? "mono"
                : `${String(mic.settings.channel_count)} channels, saved as mono`,
              latencyText,
              mic.label === "" ? "Microphone" : mic.label,
            ].join(" · ")}
      </p>
    </ProModule>
  );
}
