import { onlineManager } from "@tanstack/react-query";
import { CloudOff, Wifi } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ICON_STROKE } from "./nav-items";

const BACK_ONLINE_VISIBLE_MS = 3_000;

function useIsOnline(): boolean {
  return useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
}

export function OfflineBanner() {
  const online = useIsOnline();
  const [wasOffline, setWasOffline] = useState(!online);
  const [showBackOnline, setShowBackOnline] = useState(false);

  if (!online && !wasOffline) {
    setWasOffline(true);
    setShowBackOnline(false);
  }
  if (online && wasOffline) {
    setWasOffline(false);
    setShowBackOnline(true);
  }

  useEffect(() => {
    if (!showBackOnline) {
      return;
    }
    const timer = window.setTimeout(() => {
      setShowBackOnline(false);
    }, BACK_ONLINE_VISIBLE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [showBackOnline]);

  return (
    <div role="status" aria-live="polite">
      {!online && (
        <p className="flex min-h-9 items-center justify-center gap-2 border-b border-line bg-raised px-4 py-1.5 text-center type-ui text-ink">
          <CloudOff
            className="size-4 shrink-0 text-warning"
            strokeWidth={ICON_STROKE}
            aria-hidden
          />
          You're offline. Lyrics you type are kept on this device.
        </p>
      )}
      {online && showBackOnline && (
        <p className="flex min-h-9 items-center justify-center gap-2 border-b border-line bg-raised px-4 py-1.5 text-center type-ui text-ink">
          <Wifi className="size-4 shrink-0 text-success" strokeWidth={ICON_STROKE} aria-hidden />
          Back online
        </p>
      )}
    </div>
  );
}
