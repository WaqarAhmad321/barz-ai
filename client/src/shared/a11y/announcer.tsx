import { useCallback, useRef, useState, type ReactNode } from "react";
import { AnnouncerContext, type Announce, type Politeness } from "./announcer-context";

const REANNOUNCE_DELAY_MS = 60;

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Record<Politeness, string>>({
    polite: "",
    assertive: "",
  });
  const timers = useRef<Partial<Record<Politeness, number>>>({});

  const announce = useCallback<Announce>((message, politeness = "polite") => {
    window.clearTimeout(timers.current[politeness]);
    setMessages((current) => ({ ...current, [politeness]: "" }));
    timers.current[politeness] = window.setTimeout(() => {
      setMessages((current) => ({ ...current, [politeness]: message }));
    }, REANNOUNCE_DELAY_MS);
  }, []);

  return (
    <AnnouncerContext value={announce}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="live-polite">
        {messages.polite}
      </div>
      <div
        className="sr-only"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="live-assertive"
      >
        {messages.assertive}
      </div>
    </AnnouncerContext>
  );
}
