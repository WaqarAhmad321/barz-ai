import type { Render } from "@barz/shared";

// The render's progress in the artist's words: "Cleaning vocals 2 of 5", "Mixing", ...
export function renderStageText(
  render: Pick<Render, "status" | "stage" | "stems_done" | "stems_total" | "kind">,
): string {
  if (render.status === "queued") return "Waiting to render";
  if (render.status === "failed") return "Render failed";
  if (render.status === "superseded") return "Replaced by a newer preview";
  if (render.status === "ready") return "Ready";
  switch (render.stage) {
    case "stems":
      return render.stems_total === null || render.stems_done === null
        ? "Cleaning vocals"
        : `Cleaning vocals ${String(Math.min(render.stems_done + 1, render.stems_total))} of ${String(render.stems_total)}`;
    case "mix":
      return "Mixing";
    case "master":
      return "Mastering";
    case "encode":
      return "Encoding MP3";
    default:
      return render.kind === "stem" ? "Cleaning the vocal" : "Rendering";
  }
}
