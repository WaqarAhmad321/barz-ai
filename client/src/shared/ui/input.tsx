import type * as React from "react";
import { cn } from "@/shared/lib/utils";
import { fieldClass } from "./field-styles";

function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldClass,
        "h-11 sm:h-9 file:mr-3 file:border-0 file:bg-transparent file:text-ink",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
