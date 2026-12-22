import type { Beat } from "@barz/shared";
import { WorkStatus } from "@/shared/ui/work-status";

// What the server is doing to a beat right now; nothing once it is done or failed.
export function BeatProgress({
  beat,
}: {
  beat: Pick<Beat, "status" | "analysis_status" | "created_at">;
}) {
  if (beat.status === "processing") {
    return (
      <WorkStatus
        label="Preparing the beat"
        since={beat.created_at}
        note="You can keep working; it plays as soon as it's ready."
      />
    );
  }
  if (
    beat.status === "ready" &&
    (beat.analysis_status === "pending" || beat.analysis_status === "running")
  ) {
    return (
      <WorkStatus
        label={
          beat.analysis_status === "running"
            ? "Finding the tempo and key"
            : "Waiting to find the tempo"
        }
        since={beat.created_at}
        note="You can play it and keep working."
      />
    );
  }
  return null;
}
