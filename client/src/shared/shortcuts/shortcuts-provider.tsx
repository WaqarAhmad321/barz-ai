import { useEffect, useState, type ReactNode } from "react";
import { shortcutsPreference } from "@/shared/preferences/preferences";
import { isMacPlatform } from "./key-combo";
import { ShortcutRegistry } from "./shortcut-registry";
import { ShortcutRegistryContext } from "./shortcuts-context";

export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(() => new ShortcutRegistry());

  useEffect(() => {
    const isMac = isMacPlatform();
    const onKeyDown = (event: KeyboardEvent) => {
      registry.dispatch(event, {
        singleKeyEnabled: shortcutsPreference.get() === "on",
        isMac,
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [registry]);

  return <ShortcutRegistryContext value={registry}>{children}</ShortcutRegistryContext>;
}
