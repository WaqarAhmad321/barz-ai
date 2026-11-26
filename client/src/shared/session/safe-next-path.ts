export const DEFAULT_NEXT_PATH = "/";

const FIRST_PRINTABLE_CHAR_CODE = 0x20;
const SECOND_SLASH_OR_BACKSLASH = /^\/(?:[/\\]|%2f|%5c)/i;

function hasUnsafeCharacter(value: string): boolean {
  return Array.from(value).some(
    (character) => character === "\\" || character.charCodeAt(0) < FIRST_PRINTABLE_CHAR_CODE,
  );
}

function isSingleSlashPath(path: string): boolean {
  return path.startsWith("/") && !SECOND_SLASH_OR_BACKSLASH.test(path);
}

function isSameOriginPath(path: string, origin: string): boolean {
  return URL.canParse(path, origin) && new URL(path, origin).origin === origin;
}

// Dot segments collapse while parsing ("/..//evil.example" becomes "//evil.example"), so the
// normalised path is checked again before it is returned.
export function safeNextPath(next: string | null | undefined, origin: string): string {
  if (next === null || next === undefined || !isSingleSlashPath(next) || hasUnsafeCharacter(next)) {
    return DEFAULT_NEXT_PATH;
  }
  if (!isSameOriginPath(next, origin)) {
    return DEFAULT_NEXT_PATH;
  }
  const url = new URL(next, origin);
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (!isSingleSlashPath(path) || !isSameOriginPath(path, origin)) {
    return DEFAULT_NEXT_PATH;
  }
  return path;
}
