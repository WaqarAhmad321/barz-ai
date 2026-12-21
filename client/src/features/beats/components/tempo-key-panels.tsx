import { useState } from "react";
import {
  camelotCode,
  keyName,
  PITCH_NAMES,
  type BeatAnalysis,
  type BeatDetail,
  type BeatPatch,
} from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { Input } from "@/shared/ui/input";
import { addTap, clampBpm, formatBpm, tapBpm } from "../lib/tempo";

const LOW_CONFIDENCE = 0.5;

export function BpmPanel({
  beat,
  analysis,
  saving,
  updating,
  onSave,
}: {
  beat: BeatDetail;
  analysis: BeatAnalysis | null;
  saving: boolean;
  updating: boolean;
  onSave: (patch: BeatPatch) => void;
}) {
  const [value, setValue] = useState(beat.bpm === null ? "" : formatBpm(beat.bpm));
  const [taps, setTaps] = useState<readonly number[]>([]);
  const shown = Number(value);
  const valid = value !== "" && Number.isFinite(shown) && shown >= 40 && shown <= 240;
  const unsure =
    beat.bpm_confidence !== null &&
    beat.bpm_confidence < LOW_CONFIDENCE &&
    beat.bpm_confirmed === null;
  return (
    <section aria-label="Tempo" className="grid gap-3 rounded-md border border-line bg-surface p-4">
      <h2 className="type-heading">Tempo</h2>
      <p className="type-body text-ink">
        {beat.bpm_detected === null
          ? "Not detected yet."
          : unsure
            ? `About ${formatBpm(beat.bpm_detected)} BPM, please confirm.`
            : `Detected ${formatBpm(beat.bpm_detected)} BPM (${String(Math.round((beat.bpm_confidence ?? 0) * 100))}% sure).`}
        {beat.bpm_confirmed !== null && ` You confirmed ${formatBpm(beat.bpm_confirmed)}.`}
      </p>
      {analysis !== null && analysis.tempo.candidates.length > 1 && (
        <div role="group" aria-label="Other readings" className="flex flex-wrap gap-1">
          {analysis.tempo.candidates.map((candidate) => (
            <Button
              key={candidate.bpm}
              variant="ghost"
              size="dense"
              onClick={() => {
                setValue(formatBpm(clampBpm(candidate.bpm)));
              }}
            >
              {formatBpm(clampBpm(candidate.bpm))}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">BPM</span>
          <Input
            type="number"
            inputMode="decimal"
            min={40}
            max={240}
            step={0.01}
            className="w-28"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
        </label>
        <Button
          variant="secondary"
          onClick={() => {
            const next = addTap(taps, performance.now());
            setTaps(next);
            const bpm = tapBpm(next);
            if (bpm !== null) {
              setValue(formatBpm(bpm));
            }
          }}
        >
          Tap{taps.length > 0 && taps.length < 4 ? ` (${String(4 - taps.length)} more)` : ""}
        </Button>
        <Button
          variant="ghost"
          disabled={!valid}
          onClick={() => {
            setValue(formatBpm(clampBpm(shown * 2)));
          }}
        >
          ×2
        </Button>
        <Button
          variant="ghost"
          disabled={!valid}
          onClick={() => {
            setValue(formatBpm(clampBpm(shown / 2)));
          }}
        >
          ÷2
        </Button>
        <Button
          disabled={!valid || saving}
          onClick={() => {
            onSave({ bpm_confirmed: clampBpm(shown) });
          }}
        >
          Confirm
        </Button>
        {beat.bpm_confirmed !== null && (
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              onSave({ bpm_confirmed: null });
            }}
          >
            Clear
          </Button>
        )}
      </div>
      <label className="flex items-center gap-2 type-body text-ink">
        <span>The one is on beat</span>
        <select
          className={`${nativeSelectClass} w-auto`}
          value={beat.downbeat_shift}
          disabled={saving}
          onChange={(event) => {
            onSave({ downbeat_shift: Number(event.target.value) });
          }}
        >
          {[0, 1, 2, 3].map((shift) => (
            <option key={shift} value={shift}>
              {shift === 0 ? "as detected" : `+${String(shift)}`}
            </option>
          ))}
        </select>
      </label>
      {updating && <p className="type-label text-ink-soft">Updating grid…</p>}
    </section>
  );
}

export function KeyPanel({
  beat,
  analysis,
  saving,
  onSave,
}: {
  beat: BeatDetail;
  analysis: BeatAnalysis | null;
  saving: boolean;
  onSave: (patch: BeatPatch) => void;
}) {
  const current = beat.key === null ? "" : `${String(beat.key.pitch_class)}:${beat.key.mode}`;
  return (
    <section aria-label="Key" className="grid gap-3 rounded-md border border-line bg-surface p-4">
      <h2 className="type-heading">Key</h2>
      <p className="type-body text-ink">
        {beat.key_detected === null
          ? "Not detected yet."
          : `Detected ${keyName(beat.key_detected)} · ${camelotCode(beat.key_detected)} (${String(Math.round(beat.key_detected.confidence * 100))}% sure).`}
        {analysis !== null && ` Runner-up: ${analysis.key.runner_up.name}.`}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Key</span>
          <select
            className={`${nativeSelectClass} w-auto`}
            value={current}
            disabled={saving || beat.key_detected === null}
            onChange={(event) => {
              const [pitch = "0", mode = "major"] = event.target.value.split(":");
              onSave({
                key_confirmed: {
                  pitch_class: Number(pitch),
                  mode: mode === "minor" ? "minor" : "major",
                },
              });
            }}
          >
            {current === "" && <option value="">Not set</option>}
            {PITCH_NAMES.flatMap((name, pitch) =>
              (["major", "minor"] as const).map((mode) => (
                <option key={`${name}-${mode}`} value={`${String(pitch)}:${mode}`}>
                  {name} {mode} · {camelotCode({ pitch_class: pitch, mode })}
                </option>
              )),
            )}
          </select>
        </label>
        {beat.key_confirmed !== null && (
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              onSave({ key_confirmed: null });
            }}
          >
            Clear
          </Button>
        )}
      </div>
    </section>
  );
}
