import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";

export interface BoothMicSettings {
  readonly devices: readonly MediaDeviceInfo[];
  readonly device: string | null;
  readonly latency_ms: number;
  readonly calibration: "none" | "stale" | "fresh";
}

const COUNT_IN_LENGTHS = [1, 2] as const;

function latencyText({ calibration, latency_ms }: BoothMicSettings): string {
  if (calibration === "none") {
    return `Estimated latency ${String(latency_ms)} ms. Calibrate for accurate timing.`;
  }
  return `Calibrated: ${String(latency_ms)} ms${
    calibration === "stale" ? " (over a month old; calibrate again)" : ""
  }.`;
}

// The booth's set-once controls: input, latency, where the take starts, how long the count-in is.
export function BoothSettings({
  beatTitle,
  hasGrid,
  disabled,
  mic,
  onDevice,
  onCalibrate,
  measures,
  startBar,
  onStartBar,
  countInMeasures,
  onCountInMeasures,
}: {
  beatTitle: string | null;
  hasGrid: boolean;
  disabled: boolean;
  mic: BoothMicSettings | null;
  onDevice: (deviceId: string | null) => void;
  onCalibrate: () => void;
  measures: number;
  startBar: number;
  onStartBar: (bar: number) => void;
  countInMeasures: number;
  onCountInMeasures: (measures: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full disabled:bg-transparent"
          aria-label="Booth settings"
          disabled={disabled}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" aria-label="Booth settings" className="w-80">
        <div className="grid gap-4">
          {beatTitle !== null && (
            <p className="type-label text-ink-soft">
              Recording over “{beatTitle}”
              {hasGrid ? "." : " (its grid isn't ready, so no count-in or click)."}
            </p>
          )}
          {mic === null ? (
            <p className="type-label text-ink-soft">
              Turn the microphone on to choose an input and check its timing.
            </p>
          ) : (
            <>
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">Input</span>
                <select
                  className={nativeSelectClass}
                  value={mic.device ?? ""}
                  onChange={(event) => {
                    onDevice(event.target.value === "" ? null : event.target.value);
                  }}
                >
                  <option value="">Default microphone</option>
                  {mic.devices.map((entry) => (
                    <option key={entry.deviceId} value={entry.deviceId}>
                      {entry.label === "" ? "Microphone" : entry.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-center justify-between gap-3">
                <p className="type-label text-ink">{latencyText(mic)}</p>
                <Button
                  variant="secondary"
                  size="dense"
                  onClick={() => {
                    setOpen(false);
                    onCalibrate();
                  }}
                >
                  Calibrate
                </Button>
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1">
              <span className="type-label text-ink-soft">Start at bar</span>
              <select
                className={nativeSelectClass}
                value={startBar}
                disabled={!hasGrid}
                onChange={(event) => {
                  onStartBar(Number(event.target.value));
                }}
              >
                {Array.from({ length: measures }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="type-label text-ink-soft">Count-in length</span>
              <select
                className={nativeSelectClass}
                value={countInMeasures}
                disabled={!hasGrid}
                onChange={(event) => {
                  onCountInMeasures(Number(event.target.value));
                }}
              >
                {COUNT_IN_LENGTHS.map((count) => (
                  <option key={count} value={count}>
                    {count === 1 ? "1 measure" : `${String(count)} measures`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
