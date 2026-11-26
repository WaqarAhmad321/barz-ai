import type { RegisteredShortcut } from "@/shared/shortcuts/shortcut-registry";

interface ShortcutGroup {
  readonly scope: string;
  readonly shortcuts: readonly RegisteredShortcut[];
}

export function scopeId(scope: string): string {
  return `shortcuts-${scope.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export function groupShortcuts(shortcuts: readonly RegisteredShortcut[]): ShortcutGroup[] {
  const groups = new Map<string, RegisteredShortcut[]>();
  const seen = new Set<string>();
  for (const shortcut of shortcuts) {
    const identity = `${shortcut.scope}|${shortcut.keys}|${shortcut.description}`;
    if (seen.has(identity)) {
      continue;
    }
    seen.add(identity);
    groups.set(shortcut.scope, [...(groups.get(shortcut.scope) ?? []), shortcut]);
  }
  return Array.from(groups, ([scope, entries]) => ({ scope, shortcuts: entries }));
}
