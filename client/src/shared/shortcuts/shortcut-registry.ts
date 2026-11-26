import { isActivatableTarget, isInsideDialog, isTextEntryTarget } from "./event-target";
import {
  isComposingEvent,
  isSingleKey,
  matchesCombo,
  parseKeyCombo,
  type KeyCombo,
  type KeyEventLike,
} from "./key-combo";

export interface ShortcutDefinition {
  readonly keys: string;
  readonly scope: string;
  readonly description: string;
  readonly handler: () => void;
}

export interface RegisteredShortcut extends ShortcutDefinition {
  readonly id: number;
  readonly combo: KeyCombo;
}

export interface ShortcutKeyEvent extends KeyEventLike {
  readonly target: EventTarget | null;
  readonly defaultPrevented: boolean;
  preventDefault: () => void;
}

export interface DispatchOptions {
  readonly singleKeyEnabled: boolean;
  readonly isMac: boolean;
}

const ACTIVATION_KEYS = new Set([" ", "enter"]);

export function canFire(
  event: ShortcutKeyEvent,
  combo: KeyCombo,
  singleKeyEnabled: boolean,
): boolean {
  if (event.defaultPrevented || isComposingEvent(event) || isInsideDialog(event.target)) {
    return false;
  }
  if (!isSingleKey(combo)) {
    return true;
  }
  if (!singleKeyEnabled || isTextEntryTarget(event.target)) {
    return false;
  }
  return !(ACTIVATION_KEYS.has(combo.key) && isActivatableTarget(event.target));
}

export class ShortcutRegistry {
  private readonly entries: RegisteredShortcut[] = [];
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly RegisteredShortcut[] = [];
  private nextId = 1;

  register(definition: ShortcutDefinition): () => void {
    const entry: RegisteredShortcut = {
      ...definition,
      id: this.nextId,
      combo: parseKeyCombo(definition.keys),
    };
    this.nextId += 1;
    this.entries.push(entry);
    this.publish();
    return () => {
      const index = this.entries.findIndex((candidate) => candidate.id === entry.id);
      if (index !== -1) {
        this.entries.splice(index, 1);
        this.publish();
      }
    };
  }

  dispatch(event: ShortcutKeyEvent, options: DispatchOptions): boolean {
    const match = this.entries.findLast((entry) => matchesCombo(event, entry.combo, options.isMac));
    if (match === undefined || !canFire(event, match.combo, options.singleKeyEnabled)) {
      return false;
    }
    event.preventDefault();
    match.handler();
    return true;
  }

  list = (): readonly RegisteredShortcut[] => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(): void {
    this.snapshot = [...this.entries];
    for (const listener of this.listeners) {
      listener();
    }
  }
}
