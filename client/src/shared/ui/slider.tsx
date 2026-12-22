import { Slider as SliderPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/shared/lib/utils";
import { useHeldValue } from "./use-held-value";

function Slider({
  className,
  thumbLabels,
  value,
  onValueChange,
  onValueCommit,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & { thumbLabels: readonly string[] }) {
  const held = useHeldValue(value);
  return (
    <SliderPrimitive.Root
      {...(held.shown === undefined ? {} : { value: held.shown })}
      onValueChange={(next) => {
        if (value !== undefined) held.hold(next);
        onValueChange?.(next);
      }}
      onValueCommit={(next) => {
        held.release();
        onValueCommit?.(next);
      }}
      onPointerUp={held.release}
      onPointerCancel={held.release}
      className={cn(
        "relative flex min-h-8 w-full touch-none items-center select-none data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col disabled:opacity-60",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative grow overflow-hidden rounded-full border border-control bg-raised data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5">
        <SliderPrimitive.Range className="absolute bg-ink data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full" />
      </SliderPrimitive.Track>
      {thumbLabels.map((label) => (
        <SliderPrimitive.Thumb
          key={label}
          aria-label={label}
          className="relative block size-5 rounded-full border-2 border-ink bg-surface transition-transform duration-micro after:absolute after:-inset-4 after:content-[''] hover:scale-110"
        />
      ))}
    </SliderPrimitive.Root>
  );
}

export { Slider };
