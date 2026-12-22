import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Draft } from "@barz/shared";
import { useTransportFrame } from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { musicalBarAt, type BarClock } from "@/shared/studio/draft-bars";
import { prompterBarAt, prompterSections } from "../lib/booth";

// Where the current line rests on the stage, as a share of its height.
const REST_LINE = 0.35;

// The booth's lyric teleprompter (app-ui.md → Record): centred lines, the bar under the shell's
// playhead large, bold and `ink`, the rest quieter and fading out; it scrolls with the transport.
// Choosing a line makes its bar the take's start.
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
  // The bar under the playhead; null while the transport rests at the top of the song.
  const [playingBar, setPlayingBar] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const placed = useRef(false);
  const sections = useMemo(() => prompterSections(draft), [draft]);
  const currentId = prompterBarAt(sections, playingBar ?? startBar)?.id ?? null;

  useTransportFrame((seconds) => {
    setPlayingBar(clock === null || seconds <= 0 ? null : musicalBarAt(clock, seconds) + 1);
  });

  // Scrolls only the teleprompter, never the page around it.
  const rest = useEffectEvent((behavior: "auto" | "smooth") => {
    const container = list.current;
    const row =
      currentId === null
        ? null
        : (container?.querySelector<HTMLElement>(`[data-bar-id="${currentId}"]`) ?? null);
    if (container !== null && row !== null) {
      container.scrollTo({
        top: row.offsetTop - container.clientHeight * REST_LINE + row.clientHeight / 2,
        behavior,
      });
    }
  });

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rest(placed.current && !still ? "smooth" : "auto");
    placed.current = true;
  }, [currentId]);

  // The stage changes size with the window, the timeline dock and a phone's rotation.
  const empty = sections.length === 0;
  useEffect(() => {
    if (empty || list.current === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      rest("auto");
    });
    observer.observe(list.current);
    return () => {
      observer.disconnect();
    };
  }, [empty]);

  if (empty) {
    return (
      <p className="absolute inset-x-6 top-[30%] text-center type-body text-ink-soft">
        No lyrics yet: write a few bars and they scroll here while you record.
      </p>
    );
  }

  return (
    <div className="absolute inset-0 [container-type:size]">
      <ol
        ref={list}
        aria-label="Teleprompter"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable: keyboard users read a long verse ahead from here.
        tabIndex={0}
        className="relative flex h-full flex-col gap-3 overflow-y-auto px-2 pt-[30cqh] pb-[65cqh] text-center [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,transparent_3%,black_26%,black_44%,transparent_72%)] focus-visible:outline-offset-[-3px] md:px-10"
      >
        {sections.map((section) => (
          <li key={section.id} className="flex flex-col items-center gap-1">
            <span className="py-1 type-label text-ink-soft">{section.title}</span>
            <ol className="flex flex-col items-center">
              {section.bars.map((bar) => {
                const current = bar.id === currentId;
                return (
                  <li
                    key={bar.id}
                    data-bar-id={bar.id}
                    aria-current={current ? "true" : undefined}
                    className="flex justify-center"
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={bar.number === startBar}
                      title={`Start at bar ${String(bar.number)}`}
                      className={cn(
                        "rounded-sm px-2 py-1 leading-[1.35] text-balance transition-colors duration-150 enabled:hover:text-ink focus-visible:outline-offset-[-2px] motion-reduce:transition-none",
                        current
                          ? "text-[length:calc(var(--lyric-size,20px)*1.05)] font-bold text-ink md:text-[length:calc(var(--lyric-size,20px)*1.5)]"
                          : "text-[length:calc(var(--lyric-size,20px)*0.8)] font-medium text-ink-faint md:text-[length:calc(var(--lyric-size,20px)*1.15)]",
                      )}
                      onClick={() => {
                        onPickBar(bar.number);
                      }}
                    >
                      <span className="sr-only">Start at bar {bar.number}: </span>
                      <span lang="ur-Latn" className="font-sans leading-[1.35] tracking-normal">
                        {bar.text}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}
