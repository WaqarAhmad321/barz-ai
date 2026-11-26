import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Skeleton } from "./skeleton";

export function LoadingBlock({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div role="status" className={cn("flex flex-col gap-3", className)}>
      <span className="sr-only">{label}</span>
      {children ?? (
        <>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-1/2" />
        </>
      )}
    </div>
  );
}
