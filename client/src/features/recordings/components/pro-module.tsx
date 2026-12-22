import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

export const MODULE_LABEL_CLASS = "type-data text-ink-soft";

export const MODULE_SELECT_CLASS =
  "h-9 rounded-xs border border-control bg-well px-2 type-data text-ink focus-visible:border-ink disabled:cursor-not-allowed disabled:opacity-60 sm:h-7";

// One unit of the Pro controls rack: its name, its switch, then a compact row of controls.
export function ProModule({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn("grid min-w-0 content-start gap-2 p-3", className)}>
      <div className="flex h-6 items-center justify-between gap-2">
        <h2 className="type-label text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
