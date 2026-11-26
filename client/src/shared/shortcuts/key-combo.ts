export interface KeyCombo {
  readonly key: string;
  readonly mod: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

export interface KeyEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly keyCode?: number;
}

const IME_PROCESS_KEY_CODE = 229;
const KEY_ALIASES: Readonly<Record<string, string>> = { space: " ", esc: "escape" };
const KEY_LABELS: Readonly<Record<string, string>> = {
  " ": "Space",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  escape: "Esc",
  enter: "Enter",
};

export function parseKeyCombo(keys: string): KeyCombo {
  const parts = keys
    .toLowerCase()
    .split("+")
    .map((part) => part.trim());
  const key = parts.at(-1) ?? "";
  const modifiers = new Set(parts.slice(0, -1));
  return {
    key: KEY_ALIASES[key] ?? (key === "" && keys.endsWith("+") ? "+" : key),
    mod: modifiers.has("mod"),
    alt: modifiers.has("alt"),
    shift: modifiers.has("shift"),
  };
}

export function isSingleKey(combo: KeyCombo): boolean {
  return !combo.mod && !combo.alt;
}

function isPrintableSymbol(key: string): boolean {
  return key.length === 1 && key.toLowerCase() === key.toUpperCase() && key !== " ";
}

export function isComposingEvent(event: KeyEventLike): boolean {
  return event.isComposing || event.keyCode === IME_PROCESS_KEY_CODE;
}

export function matchesCombo(event: KeyEventLike, combo: KeyCombo, isMac: boolean): boolean {
  const eventKey = event.key.toLowerCase();
  if (eventKey !== combo.key) {
    return false;
  }
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  const otherModPressed = isMac ? event.ctrlKey : event.metaKey;
  if (modPressed !== combo.mod || otherModPressed || event.altKey !== combo.alt) {
    return false;
  }
  return isPrintableSymbol(combo.key) || event.shiftKey === combo.shift;
}

export function formatKeyCombo(combo: KeyCombo, isMac: boolean): string[] {
  const parts: string[] = [];
  if (combo.mod) {
    parts.push(isMac ? "⌘" : "Ctrl");
  }
  if (combo.alt) {
    parts.push(isMac ? "⌥" : "Alt");
  }
  if (combo.shift) {
    parts.push("Shift");
  }
  parts.push(KEY_LABELS[combo.key] ?? combo.key.toUpperCase());
  return parts;
}

export function isMacPlatform(): boolean {
  return /mac|iphone|ipad|ipod/i.test(navigator.userAgent);
}
