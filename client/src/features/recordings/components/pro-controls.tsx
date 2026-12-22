import { SlidersVertical } from "lucide-react";
import type { ReactNode } from "react";
import { Kbd } from "@/shared/ui/kbd";
import { Toggle } from "@/shared/ui/toggle";

export const PRO_PANEL_ID = "booth-pro-controls";

export function ProControlsButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  return (
    <Toggle
      className="border-line bg-transparent text-ink-soft data-[state=on]:border-ink-soft data-[state=on]:bg-raised data-[state=on]:text-ink"
      pressed={open}
      aria-expanded={open}
      aria-controls={open ? PRO_PANEL_ID : undefined}
      onPressedChange={onToggle}
    >
      <SlidersVertical aria-hidden />
      Pro controls
      <Kbd keys={["P"]} className="pointer-coarse:hidden" />
    </Toggle>
  );
}

// The booth's rack under the stage: one row of modules, stacked on a phone.
export function ProControls({ children }: { children: ReactNode }) {
  return (
    <section
      id={PRO_PANEL_ID}
      aria-label="Pro controls"
      className="grid shrink-0 divide-y divide-line rounded-lg border border-line bg-surface @min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.5fr)] @min-[1100px]:divide-x @min-[1100px]:divide-y-0"
    >
      {children}
    </section>
  );
}
