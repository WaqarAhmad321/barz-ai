import { useState } from "react";
import { Link } from "react-router";
import { usePreference } from "@/shared/preferences/device-preference";
import { shortcutsPreference } from "@/shared/preferences/preferences";
import { formatKeyCombo, isMacPlatform, isSingleKey } from "@/shared/shortcuts/key-combo";
import { useRegisteredShortcuts, useShortcut } from "@/shared/shortcuts/shortcuts-context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Kbd } from "@/shared/ui/kbd";
import { groupShortcuts, scopeId } from "./group-shortcuts";

export function ShortcutsDialog() {
  const [open, setOpen] = useState(false);
  const shortcuts = useRegisteredShortcuts();
  const singleKeys = usePreference(shortcutsPreference);
  const isMac = isMacPlatform();

  useShortcut({
    keys: "?",
    scope: "Anywhere",
    description: "Show keyboard shortcuts",
    handler: () => {
      setOpen(true);
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            {singleKeys === "on"
              ? "Single-key shortcuts work when you're not typing in a field."
              : "Single-key shortcuts are off. Ctrl and Cmd shortcuts still work."}{" "}
            <Link
              to="/settings/appearance"
              className="text-ink underline underline-offset-4"
              onClick={() => {
                setOpen(false);
              }}
            >
              Change in Appearance
            </Link>
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-6">
          {groupShortcuts(shortcuts).map((group) => (
            <section key={group.scope} aria-labelledby={scopeId(group.scope)}>
              <h3 id={scopeId(group.scope)} className="mb-2 type-label">
                {group.scope}
              </h3>
              <dl className="flex flex-col divide-y divide-line">
                {group.shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.id}
                    className="group flex items-center justify-between gap-4 py-2"
                    data-disabled={singleKeys === "off" && isSingleKey(shortcut.combo)}
                  >
                    <dt className="type-ui text-ink group-data-[disabled=true]:text-ink-faint">
                      {shortcut.description}
                    </dt>
                    <dd>
                      <Kbd keys={formatKeyCombo(shortcut.combo, isMac)} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
