import { useState } from "react";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import type { Microphone } from "../api/recorder";
import type { CalibrationResult } from "../lib/calibration";

// Plays chirps through the output and times their return through the mic.
export function CalibrationDialog({
  mic,
  open,
  onOpenChange,
  onSave,
}: {
  mic: Microphone | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (latencyMs: number) => void;
}) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CalibrationResult | null>(null);

  async function run() {
    if (mic === null) {
      return;
    }
    setRunning(true);
    setResult(null);
    try {
      setResult(await mic.calibrate());
    } finally {
      setRunning(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setResult(null);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Calibrate timing</DialogTitle>
          <DialogDescription>
            Hold a headphone earcup against the microphone (or turn speakers on low with the
            headphones unplugged), then press Start. Ten short chirps play; we time how long each
            takes to come back.
          </DialogDescription>
        </DialogHeader>
        {result !== null &&
          (result.ok ? (
            <p role="status" className="type-body text-ink">
              Round trip {result.latency_ms} ms ({result.found} of 10 chirps found, within{" "}
              {result.spread_ms.toFixed(1)} ms of each other).
            </p>
          ) : (
            <p role="alert" className="type-body text-danger">
              Only {result.found} of 10 chirps came back clearly
              {result.spread_ms === null ? "" : `, ${result.spread_ms.toFixed(1)} ms apart`}. Turn
              the volume up, hold the earcup closer, or try a quieter room.
            </p>
          ))}
        <DialogFooter className="gap-2">
          <Button variant="secondary" disabled={running || mic === null} onClick={() => void run()}>
            {running ? "Listening…" : result === null ? "Start" : "Try again"}
          </Button>
          {result?.ok === true && (
            <Button
              onClick={() => {
                onSave(result.latency_ms);
                onOpenChange(false);
              }}
            >
              Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
