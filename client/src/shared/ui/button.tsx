import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "@/shared/lib/utils";

const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-sm border border-transparent whitespace-nowrap select-none",
    "type-ui transition-colors duration-micro ease-standard",
    "disabled:pointer-events-none disabled:border-transparent disabled:bg-raised disabled:text-ink-faint",
    "aria-disabled:pointer-events-none aria-disabled:bg-raised aria-disabled:text-ink-faint",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
    "pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1.5 pointer-coarse:after:inset-x-0 pointer-coarse:after:content-['']",
  ],
  {
    variants: {
      variant: {
        primary:
          "bg-primary font-semibold text-primary-foreground hover:bg-kashi-hover active:bg-kashi-press",
        secondary: "border-control bg-surface text-ink hover:bg-raised active:bg-selection",
        ghost: "bg-transparent text-ink-soft hover:bg-raised hover:text-ink active:bg-selection",
        destructive: "border-danger bg-surface text-danger hover:bg-raised",
        "destructive-solid": "bg-danger font-semibold text-page hover:opacity-90",
        ink: "bg-ink font-semibold text-page hover:opacity-90",
        link: "h-auto border-0 px-0 text-ink underline underline-offset-4 hover:text-ink-soft",
      },
      size: {
        default: "h-11 px-4 sm:h-9",
        dense: "h-8 px-3 [&_svg:not([class*='size-'])]:size-4",
        touch: "h-11 px-5",
        icon: "size-11 sm:size-9",
        "icon-dense": "size-8 [&_svg:not([class*='size-'])]:size-4",
        "icon-touch": "size-11",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0 sm:h-auto" }],
    defaultVariants: { variant: "primary", size: "default" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
export type { ButtonProps };
