import { BAR_TEXT_MAX, barText, POCKET_BARS_MAX } from "@barz/shared";

const LINE_BREAKS = /\r\n|[\n\r\u2028\u2029]/u;
// A slash separates bars ("raat ki train / khaali platform"), except between digits ("24/7").
const BAR_SLASH = /(?<!\d)\/|\/(?!\d)/u;
const CHOICE = /^\s*(\d{1,2})\s*[.)]?\s*$/u;
// Characters a bar refuses: controls, direction overrides and isolates, invisible spacers.
// WhatsApp clients sometimes add them.
export const REFUSED_CHARACTERS =
  /(?![\n\t])\p{Cc}|[\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]/gu;

export function splitBars(text: string): string[] {
  return text
    .split(LINE_BREAKS)
    .flatMap((line) => line.split(BAR_SLASH))
    .map((bar) => bar.trim())
    .filter((bar) => bar !== "");
}

// Bars as a draft accepts them: clean, one line, at most 300 characters, at most 16 of them.
export function pocketBars(raw: readonly string[]): { bars: string[]; cut: boolean } {
  const clean = raw
    .map((bar) => bar.normalize("NFC").replace(REFUSED_CHARACTERS, "").replace(/\s+/gu, " ").trim())
    .filter((bar) => bar !== "")
    .map((bar) => Array.from(bar).slice(0, BAR_TEXT_MAX).join(""))
    .filter((bar) => barText.safeParse(bar).success);
  return { bars: clean.slice(0, POCKET_BARS_MAX), cut: clean.length > POCKET_BARS_MAX };
}

// The 1-based number of a listed choice, or null when the message is anything else.
export function parseChoice(text: string, options: number): number | null {
  const digits = CHOICE.exec(text)?.[1];
  if (digits === undefined) return null;
  const choice = Number(digits);
  return choice >= 1 && choice <= options ? choice : null;
}
