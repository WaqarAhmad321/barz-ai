import { CircleAlert } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { Button } from "./button";

export function ErrorState({
  title,
  detail,
  onRetry,
  retrying = false,
  retryLabel = "Try again",
  className,
}: {
  title: string;
  detail: string;
  onRetry?: () => void;
  retrying?: boolean;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      aria-live="polite"
      className={cn(
        "mx-auto flex max-w-[460px] flex-col items-center gap-3 py-12 text-center",
        className,
      )}
    >
      <CircleAlert className="size-6 text-danger" strokeWidth={1.75} aria-hidden />
      <p className="type-heading text-ink">{title}</p>
      <p className="type-body text-ink-soft">{detail}</p>
      {onRetry !== undefined && (
        <Button variant="secondary" className="mt-2" disabled={retrying} onClick={onRetry}>
          {retrying ? "Retrying…" : retryLabel}
        </Button>
      )}
    </div>
  );
}
