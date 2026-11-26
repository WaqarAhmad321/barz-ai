import { cn } from "@/shared/lib/utils";

export function Kbd({ keys, className }: { keys: readonly string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-xs border border-line bg-raised px-1.5 type-data text-ink-soft"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
