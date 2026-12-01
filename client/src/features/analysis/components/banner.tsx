import type { ReactNode } from "react";

export function Banner({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-md border border-line bg-surface px-3 py-2 type-body text-ink"
    >
      {children}
    </p>
  );
}
