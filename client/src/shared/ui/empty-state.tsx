import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-[420px] flex-col items-center gap-3 py-12 text-center",
        className,
      )}
    >
      <Icon className="size-6 text-ink-soft" strokeWidth={1.75} aria-hidden />
      <p className="type-heading text-ink">{title}</p>
      {description !== undefined && <p className="type-body text-ink-soft">{description}</p>}
      {action !== undefined && <div className="mt-2">{action}</div>}
    </div>
  );
}
