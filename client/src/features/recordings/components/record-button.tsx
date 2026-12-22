import type { Ref } from "react";
import { cn } from "@/shared/lib/utils";

// The booth's one red control: a circle that records, a square that stops.
export function RecordButton({
  ref,
  recording,
  disabled,
  onPress,
}: {
  ref: Ref<HTMLButtonElement>;
  recording: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={recording ? "Stop recording" : "Record"}
      aria-keyshortcuts="R"
      disabled={disabled}
      onClick={onPress}
      className={cn(
        "group flex size-20 shrink-0 items-center justify-center rounded-full border bg-surface transition-colors duration-micro ease-standard enabled:hover:bg-raised focus-visible:outline-offset-4",
        recording ? "border-rec" : "border-control",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "bg-rec transition-[border-radius,width,height] duration-state ease-standard group-disabled:opacity-40",
          recording ? "size-7 rounded-xs" : "size-14 rounded-full",
        )}
      />
    </button>
  );
}
