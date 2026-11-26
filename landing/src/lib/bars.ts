export const MAX_BARS = 4;
export const MAX_BAR_CHARACTERS = 400;

export interface ClampedBars {
  text: string;
  cut: boolean;
}

export function normaliseLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

export function clampBars(raw: string): ClampedBars {
  const normalised = normaliseLineBreaks(raw);
  const lines = normalised.split("\n");
  const byLines = lines.length > MAX_BARS ? lines.slice(0, MAX_BARS).join("\n") : normalised;
  const text = byLines.length > MAX_BAR_CHARACTERS ? cutAt(byLines, MAX_BAR_CHARACTERS) : byLines;
  return { text, cut: text !== normalised };
}

function cutAt(text: string, length: number): string {
  const lastKept = text.charCodeAt(length - 1);
  const splitsSurrogatePair = lastKept >= 0xd800 && lastKept <= 0xdbff;
  return text.slice(0, splitsSurrogatePair ? length - 1 : length);
}

export function splitBars(text: string): string[] {
  return normaliseLineBreaks(text).split("\n");
}
