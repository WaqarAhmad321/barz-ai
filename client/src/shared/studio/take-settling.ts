import type { Take } from "@barz/shared";

// A take still being processed or analysed. A mix made now would miss its automatic settings, and
// one still processing can't render at all.
export function takeSettling(take: Pick<Take, "status" | "analysis_status">): boolean {
  return (
    take.status === "processing" ||
    (take.status === "ready" &&
      (take.analysis_status === "pending" || take.analysis_status === "running"))
  );
}
