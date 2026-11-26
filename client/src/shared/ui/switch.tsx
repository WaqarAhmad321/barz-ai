import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/shared/lib/utils";

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border border-control bg-raised transition-colors duration-micro ease-standard",
        "after:absolute after:-inset-2.5 after:content-[''] data-checked:border-ink data-checked:bg-ink disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-[3px] rounded-full bg-control transition-transform duration-micro ease-standard data-checked:translate-x-[19px] data-checked:bg-page" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
