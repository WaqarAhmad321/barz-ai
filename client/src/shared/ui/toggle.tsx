import { cva, type VariantProps } from "class-variance-authority";
import { Toggle as TogglePrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/shared/lib/utils";

const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 type-ui whitespace-nowrap transition-colors duration-micro ease-standard disabled:pointer-events-none disabled:text-ink-faint data-[state=on]:border-ink data-[state=on]:bg-ink data-[state=on]:text-page [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      look: {
        chip: "h-11 rounded-full border border-control bg-surface px-4 text-ink hover:bg-raised sm:h-9",
        plain:
          "h-9 rounded-sm border border-transparent px-2.5 text-ink-soft hover:bg-raised hover:text-ink",
      },
    },
    defaultVariants: { look: "chip" },
  },
);

function Toggle({
  className,
  look,
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants>) {
  return <TogglePrimitive.Root className={cn(toggleVariants({ look }), className)} {...props} />;
}

export { Toggle, toggleVariants };
