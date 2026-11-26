import { describe, expect, it, vi } from "vitest";
import { formatKeyCombo, matchesCombo, parseKeyCombo } from "./key-combo";
import { ShortcutRegistry, type ShortcutKeyEvent } from "./shortcut-registry";

function keyEvent(key: string, overrides: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    target: document.body,
    defaultPrevented: false,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

const on = { singleKeyEnabled: true, isMac: false };

describe("key combos", () => {
  it("matches mod to Ctrl off Mac and Cmd on Mac", () => {
    const combo = parseKeyCombo("mod+1");
    expect(matchesCombo(keyEvent("1", { ctrlKey: true }), combo, false)).toBe(true);
    expect(matchesCombo(keyEvent("1", { metaKey: true }), combo, false)).toBe(false);
    expect(matchesCombo(keyEvent("1", { metaKey: true }), combo, true)).toBe(true);
  });

  it("matches ? whether or not Shift is reported", () => {
    expect(matchesCombo(keyEvent("?", { shiftKey: true }), parseKeyCombo("?"), false)).toBe(true);
  });

  it("formats keys for the shortcut list", () => {
    expect(formatKeyCombo(parseKeyCombo("mod+k"), false)).toEqual(["Ctrl", "K"]);
    expect(formatKeyCombo(parseKeyCombo("mod+k"), true)).toEqual(["⌘", "K"]);
    expect(formatKeyCombo(parseKeyCombo("space"), false)).toEqual(["Space"]);
  });
});

describe("ShortcutRegistry", () => {
  it("fires a single-key shortcut outside text fields", () => {
    const registry = new ShortcutRegistry();
    const handler = vi.fn();
    registry.register({ keys: "n", scope: "Your studio", description: "New song", handler });
    const event = keyEvent("n");
    expect(registry.dispatch(event, on)).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("ignores single keys while typing, composing or turned off", () => {
    const registry = new ShortcutRegistry();
    const handler = vi.fn();
    registry.register({ keys: "n", scope: "Your studio", description: "New song", handler });
    const input = document.createElement("input");
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    expect(registry.dispatch(keyEvent("n", { target: input }), on)).toBe(false);
    expect(registry.dispatch(keyEvent("n", { target: editor }), on)).toBe(false);
    expect(registry.dispatch(keyEvent("n", { isComposing: true }), on)).toBe(false);
    expect(registry.dispatch(keyEvent("n", { keyCode: 229 }), on)).toBe(false);
    expect(registry.dispatch(keyEvent("n"), { ...on, singleKeyEnabled: false })).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps Ctrl/Cmd shortcuts working while typing and with single keys off", () => {
    const registry = new ShortcutRegistry();
    const handler = vi.fn();
    registry.register({ keys: "mod+2", scope: "Studio", description: "Go to Record", handler });
    const input = document.createElement("textarea");
    registry.dispatch(keyEvent("2", { ctrlKey: true, target: input }), {
      ...on,
      singleKeyEnabled: false,
    });
    expect(handler).toHaveBeenCalledOnce();
  });

  it("leaves Space on a focused button to the button", () => {
    const registry = new ShortcutRegistry();
    const handler = vi.fn();
    registry.register({ keys: "space", scope: "Studio", description: "Play or pause", handler });
    expect(registry.dispatch(keyEvent(" ", { target: document.createElement("button") }), on)).toBe(
      false,
    );
    expect(registry.dispatch(keyEvent(" "), on)).toBe(true);
  });

  it("ignores keys pressed inside a dialog", () => {
    const registry = new ShortcutRegistry();
    const handler = vi.fn();
    registry.register({ keys: "n", scope: "Your studio", description: "New song", handler });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inside = document.createElement("button");
    dialog.append(inside);
    expect(registry.dispatch(keyEvent("n", { target: inside }), on)).toBe(false);
  });

  it("lets the latest registration win and unregisters cleanly", () => {
    const registry = new ShortcutRegistry();
    const first = vi.fn();
    const second = vi.fn();
    registry.register({ keys: "?", scope: "Anywhere", description: "Shortcuts", handler: first });
    const stop = registry.register({
      keys: "?",
      scope: "Studio",
      description: "Studio keys",
      handler: second,
    });
    registry.dispatch(keyEvent("?"), on);
    expect(second).toHaveBeenCalledOnce();
    stop();
    registry.dispatch(keyEvent("?"), on);
    expect(first).toHaveBeenCalledOnce();
    expect(registry.list()).toHaveLength(1);
  });
});
