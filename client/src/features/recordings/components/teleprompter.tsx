import { useEffect, useRef, useState } from "react";
import type { Draft } from "@barz/shared";
import { useTransport, useTransportFrame } from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { barIdAtSeconds, barStartSeconds, type BarClock } from "@/shared/studio/draft-bars";
import { prompterSections } from "../lib/booth";

// The booth's lyric teleprompter (app-ui.md → Record): the bar under the shell's playhead is
// `ink` and 10% larger, the rest `ink-faint`; it scrolls with the transport. A bar's number
// moves the playhead there and picks it as the take's start.
export function Teleprompter({
  draft,
  clock,
  startBar,
  disabled,
  onPickBar,
}: {
  draft: Draft;
  clock: BarClock | null;
  startBar: number;
  disabled: boolean;
  onPickBar: (barNumber: number) => void;
}) {
  const transport = useTransport();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const sections = prompterSections(draft);

  useTransportFrame((seconds) => {
    setCurrentId(barIdAtSeconds(draft, seconds, clock));
  });

  useEffect(() => {
    if (currentId === null || list.current === null) {
      return;
    }
    const container = list.current;
    const row = container.querySelector<HTMLElement>(`[data-bar-id="${currentId}"]`);
    if (row === null) {
      return;
    }
    // Scrolls only the teleprompter, never the page around it.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      top: row.offsetTop - container.clientHeight / 2 + row.clientHeight / 2,
      behavior: still ? "auto" : "smooth",
    });
  }, [currentId]);

  if (sections.length === 0) {
    return (
      <p className="px-4 py-8 text-center type-body text-ink-soft">
        No lyrics yet: write a few bars and they scroll here while you record.
      </p>
    );
  }

  return (
    <ol
      ref={list}
      aria-label="Teleprompter"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable: keyboard users read a long verse ahead from here.
      tabIndex={0}
      className="relative flex max-h-[min(42svh,360px)] flex-col gap-4 overflow-y-auto px-3 py-6 md:px-6"
    >
      {sections.map((section) => (
        <li key={section.id} className="flex flex-col gap-1">
          <span className="type-label text-ink-faint">{section.title}</span>
          <ol className="flex flex-col">
            {section.bars.map((bar) => {
              const current = bar.id === currentId;
              return (
                <li
                  key={bar.id}
                  data-bar-id={bar.id}
                  aria-current={current ? "true" : undefined}
                  className="flex items-baseline gap-3"
                >
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Start at bar ${String(bar.number)}`}
                    aria-pressed={bar.number === startBar}
                    className={cn(
                      "w-8 shrink-0 rounded-xs text-right type-data text-ink-faint hover:text-ink disabled:hover:text-ink-faint",
                      bar.number === startBar && "font-semibold text-ink",
                    )}
                    onClick={() => {
                      const seconds = barStartSeconds(draft, bar.id, clock);
                      if (seconds !== null) {
                        transport.seek(seconds);
                      }
                      onPickBar(bar.number);
                    }}
                  >
                    {bar.number}
                  </button>
                  <span
                    lang="ur-Latn"
                    className={cn(
                      "min-w-0 type-lyric transition-colors duration-150 motion-reduce:transition-none",
                      current ? "text-[110%] text-ink" : "text-ink-faint",
                    )}
                  >
                    {bar.text}
                  </span>
                </li>
              );
            })}
          </ol>
        </li>
      ))}
    </ol>
  );
}
