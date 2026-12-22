import type { ReactNode } from "react";

export function AnalysisPage({ children }: { readonly children: ReactNode }) {
  return <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">{children}</div>;
}
