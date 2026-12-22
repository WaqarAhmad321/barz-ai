import { Mic } from "lucide-react";
import type { Draft, TakeRole } from "@barz/shared";
import { formatClock } from "@/shared/audio/musical-time";
import type { PeaksDocument } from "@/shared/audio/peaks";
import { cn } from "@/shared/lib/utils";
import type { BarClock } from "@/shared/studio/draft-bars";
import { ROLE_LABELS } from "../lib/booth";
import {
  StageWaveform,
  type LiveCapture,
  type StagePunch,
  type StageVoice,
} from "./stage-waveform";
import { Teleprompter } from "./teleprompter";

export type BoothPhase = "setup" | "recording" | "review";

const CHIP_CLASS =
  "pointer-events-none absolute top-4 flex h-8 items-center gap-2 rounded-full border border-line bg-surface px-3 type-label text-ink";

function takeLabel(
  role: TakeRole,
  takeNumber: number,
  phase: BoothPhase,
  startBar: number,
  punch: StagePunch | null,
): string {
  const take = `Take ${String(takeNumber)}`;
  if (punch !== null) {
    return `${ROLE_LABELS[role]} · ${phase === "setup" ? "next is " : ""}${take} · ${punch.label}`;
  }
  const from = startBar === 1 ? "" : ` · from bar ${String(startBar)}`;
  return phase === "setup"
    ? `${ROLE_LABELS[role]} · next is ${take}${from}`
    : `${ROLE_LABELS[role]} · ${take}`;
}

// The one panel the artist performs to: lyrics in front, the beat and the voice behind them.
export function Stage({
  draft,
  clock,
  startBar,
  role,
  takeNumber,
  phase,
  seconds,
  countLeft,
  canPickBar,
  onPickBar,
  beat,
  voice,
  live,
  punch,
}: {
  draft: Draft;
  clock: BarClock | null;
  startBar: number;
  role: TakeRole;
  takeNumber: number;
  phase: BoothPhase;
  seconds: number;
  countLeft: number | null;
  canPickBar: boolean;
  onPickBar: (bar: number) => void;
  beat: PeaksDocument | null;
  voice: StageVoice | null;
  live: LiveCapture | null;
  punch: StagePunch | null;
}) {
  const recording = phase === "recording";
  return (
    <div
      className={cn(
        "relative h-[340px] shrink-0 overflow-hidden rounded-lg border bg-surface transition-colors duration-state sm:h-[460px] @min-[1100px]:h-auto @min-[1100px]:min-h-[180px] @min-[1100px]:flex-1",
        recording ? "border-rec" : "border-line",
      )}
    >
      <StageWaveform beat={beat} voice={voice} clock={clock} live={live} punch={punch} />
      <Teleprompter
        draft={draft}
        clock={clock}
        startBar={startBar}
        disabled={!canPickBar}
        onPickBar={onPickBar}
      />
      <p className={cn(CHIP_CLASS, "left-4")}>
        <Mic className="size-3.5 text-ink-soft" aria-hidden />
        {takeLabel(role, takeNumber, phase, startBar, punch)}
      </p>
      <p className={cn(CHIP_CLASS, "right-4 tabular-nums")}>
        <span
          aria-hidden
          className={cn(
            "size-2 rounded-full bg-rec",
            recording ? "motion-safe:animate-pulse" : "opacity-60",
          )}
        />
        REC {formatClock(seconds).replace(/^0/u, "")}
      </p>
      {countLeft !== null && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,var(--surface)_8%,transparent_36%)]"
        >
          <span className="type-display text-[8rem] leading-none text-ink tabular-nums">
            {countLeft}
          </span>
        </div>
      )}
    </div>
  );
}
