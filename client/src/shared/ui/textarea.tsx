import type * as React from "react";
import { cn } from "@/shared/lib/utils";
import { fieldClass } from "./field-styles";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClass, "field-sizing-content min-h-24 py-2.5 leading-normal", className)}
      {...props}
    />
  );
}

export { Textarea };
