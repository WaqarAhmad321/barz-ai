export const DEFAULT_NEXT_PATH = "/";

const FIRST_PRINTABLE_CHAR_CODE = 0x20;

function hasUnsafeCharacter(value: string): boolean {
  return Array.from(value).some(
    (character) => character === "\\" || character.charCodeAt(0) < FIRST_PRINTABLE_CHAR_CODE,
  );
}

export function safeNextPath(next: string | null | undefined, origin: string): string {
  if (next === null || next === undefined || next === "") {
    return DEFAULT_NEXT_PATH;
  }
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return DEFAULT_NEXT_PATH;
  }
  if (hasUnsafeCharacter(next)) {
    return DEFAULT_NEXT_PATH;
  }
  if (!URL.canParse(next, origin)) {
    return DEFAULT_NEXT_PATH;
  }
  const url = new URL(next, origin);
  if (url.origin !== origin) {
    return DEFAULT_NEXT_PATH;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
