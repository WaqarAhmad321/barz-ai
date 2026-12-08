import { MIX_BOUNDS, type Mix, type MixPatch } from "@barz/shared";
import { Slider } from "@/shared/ui/slider";
import { Toggle } from "@/shared/ui/toggle";

const STEP_DB = 0.5;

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
      className="grid w-60 shrink-0 content-start gap-3 rounded-md border border-line bg-surface p-3"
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
      <div className="flex items-center gap-2">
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
