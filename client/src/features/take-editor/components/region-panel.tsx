import type { BarClock } from "@/shared/studio/draft-bars";
import { Slider } from "@/shared/ui/slider";
import {
  GAIN_MAX_DB,
  GAIN_MIN_DB,
  movedBy,
  regionEnd,
  type Edit,
  type Region,
} from "../lib/edit-model";
import { EDIT_SAMPLE_RATE } from "../lib/schedule";
import { formatPlace, formatShift } from "../lib/view";

const GAIN_STEP_DB = 0.5;

function formatGain(db: number): string {
  return `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(db).toFixed(1)} dB`;
}

// Where the chosen region sits, how far it moved, and its gain.
export function RegionPanel({
  edit,
  region,
  clock,
  onGainPreview,
  onGain,
}: {
  edit: Edit;
  region: Region | null;
  clock: BarClock | null;
  onGainPreview: (db: number) => void;
  onGain: (db: number) => void;
}) {
  if (region === null) {
    return (
      <p className="type-label">
        Click the vocal to place the playhead, then press S to cut. Drag a piece to move it, drag
        its edges to trim it. The faint waveform is the original.
      </p>
    );
  }
  const shift = movedBy(edit, region) / EDIT_SAMPLE_RATE;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 type-data text-ink-soft">
      <span>
        Starts{" "}
        <b className="font-semibold text-ink">
          {formatPlace(region.start / EDIT_SAMPLE_RATE, clock)}
        </b>
      </span>
      <span>
        Length{" "}
        <b className="font-semibold text-ink">
          {((regionEnd(region) - region.start) / EDIT_SAMPLE_RATE).toFixed(2)} s
        </b>
      </span>
      <span aria-live="polite" data-testid="region-shift">
        {shift === 0 ? (
          "Where it was recorded"
        ) : (
          <>
            Moved <b className="font-semibold text-ink">{formatShift(shift)}</b>{" "}
            {shift > 0 ? "later" : "earlier"}
          </>
        )}
      </span>
      <span className="flex items-center gap-3">
        Gain
        <span className="block w-32">
          <Slider
            thumbLabels={["Region gain"]}
            min={GAIN_MIN_DB}
            max={GAIN_MAX_DB}
            step={GAIN_STEP_DB}
            value={[region.gain_db]}
            onValueChange={([db]) => {
              if (db !== undefined) onGainPreview(db);
            }}
            onValueCommit={([db]) => {
              if (db !== undefined) onGain(db);
            }}
          />
        </span>
        <b className="w-14 font-semibold text-ink">{formatGain(region.gain_db)}</b>
      </span>
    </div>
  );
}
