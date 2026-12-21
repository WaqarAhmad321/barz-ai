import { WRITE_LYRICS_MIN_BARS, type Draft } from "@barz/shared";
import { filledBarCount, isFilledBar } from "@/shared/studio/draft-bars";
import { sectionTitle } from "@/shared/studio/section-title";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const LISTED_SECTIONS_MAX = 3;
const HOOK_TYPES = new Set(["hook", "chorus"]);

// The Write page's Display heading in the artist's voice (app-ui.md → Studio v2): the next
// section to write, in Roman Urdu.
export function writeHeading(draft: Draft): string {
  if (filledBarCount(draft) === 0) {
    return "Pehla bar likho.";
  }
  const unwritten = draft.sections.find(
    (section) => !section.bars.some((bar) => isFilledBar(bar.text)),
  );
  if (unwritten !== undefined) {
    return `${sectionTitle(draft, unwritten)} likho.`;
  }
  if (filledBarCount(draft) >= WRITE_LYRICS_MIN_BARS) {
    return "Likh liya. Ab record karo.";
  }
  if (!draft.sections.some((section) => HOOK_TYPES.has(section.type))) {
    return "Hook likho.";
  }
  return "Agla verse likho.";
}

function editedAgo(savedAt: Date, now: number): string {
  const elapsed = Math.max(0, now - savedAt.getTime());
  if (elapsed < MINUTE_MS) {
    return "edited just now";
  }
  if (elapsed < HOUR_MS) {
    return `edited ${String(Math.floor(elapsed / MINUTE_MS))} min ago`;
  }
  if (elapsed < DAY_MS) {
    return `edited ${String(Math.floor(elapsed / HOUR_MS))} h ago`;
  }
  const days = Math.floor(elapsed / DAY_MS);
  return `edited ${String(days)} day${days === 1 ? "" : "s"} ago`;
}

function writtenSections(draft: Draft): string {
  const names = draft.sections
    .filter((section) => section.bars.some((bar) => isFilledBar(bar.text)))
    .map((section) => sectionTitle(draft, section));
  if (names.length === 0) {
    return "Nothing down yet";
  }
  if (names.length > LISTED_SECTIONS_MAX) {
    return `${String(names.length)} sections are down`;
  }
  if (names.length === 1) {
    return `${names.join("")} is down`;
  }
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""} are down`;
}

// The facts above the heading: "Draft 7 · edited 4 min ago · Hook and Verse 1 are down".
export function writeContextLine(parts: {
  readonly draft: Draft;
  readonly revision: number;
  readonly saved_at: Date | null;
  readonly now: number;
}): string {
  return [
    parts.revision > 0 ? `Draft ${String(parts.revision)}` : "New draft",
    parts.saved_at === null ? null : editedAgo(parts.saved_at, parts.now),
    writtenSections(parts.draft),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}
