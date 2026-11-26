import { createContext, use, useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { RegisteredShortcut, ShortcutRegistry } from "./shortcut-registry";

export const ShortcutRegistryContext = createContext<ShortcutRegistry | null>(null);

function useRegistry(): ShortcutRegistry {
  const registry = use(ShortcutRegistryContext);
  if (registry === null) {
    throw new Error("useShortcut needs a ShortcutsProvider above it.");
  }
  return registry;
}

export interface UseShortcutOptions {
  readonly keys: string;
  readonly scope: string;
  readonly description: string;
  readonly handler: () => void;
  readonly enabled?: boolean;
}

export function useShortcut({
  keys,
  scope,
  description,
  handler,
  enabled = true,
}: UseShortcutOptions) {
  const registry = useRegistry();
  const onShortcut = useEffectEvent(handler);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    return registry.register({
      keys,
      scope,
      description,
      handler: () => {
        onShortcut();
      },
    });
  }, [registry, keys, scope, description, enabled]);
}

export function useRegisteredShortcuts(): readonly RegisteredShortcut[] {
  const registry = useRegistry();
  return useSyncExternalStore(registry.subscribe, registry.list, registry.list);
}
