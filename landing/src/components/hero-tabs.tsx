"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { barBox, hero } from "@/content/home";
import { appLinks } from "@/lib/app-links";
import { splitBars } from "@/lib/bars";
import { useBarAnalysis } from "@/lib/live-engine-store";
import { MOTION_OK } from "@/lib/motion";
import { firstFrame, nextFrame, visibleBars, type ExampleTrack } from "@/lib/typing";
import { BarBox } from "./bar-box";
import { PrimaryButton } from "./primary-button";
import { RecordPanel } from "./record-panel";

type TabId = "write" | "record";
const TABS: readonly TabId[] = ["write", "record"];

interface HeroTabsProps {
  tracks: readonly ExampleTrack[];
  engineDataUrl: string | null;
}

export function HeroTabs({ tracks, engineDataUrl }: HeroTabsProps) {
  const baseId = useId();
  const [active, setActive] = useState<TabId>("write");
  const [bars, setBars] = useState("");
  const tabRefs = useRef(new Map<TabId, HTMLButtonElement>());
  const live = useBarAnalysis(engineDataUrl, bars, null);
  const typing = useExampleTyping(tracks, active !== "write");

  const select = (tab: TabId, focus: boolean) => {
    setActive(tab);
    if (focus) tabRefs.current.get(tab)?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(active);
    const last = TABS.length - 1;
    const target =
      event.key === "ArrowRight"
        ? TABS[index === last ? 0 : index + 1]
        : event.key === "ArrowLeft"
          ? TABS[index === 0 ? last : index - 1]
          : event.key === "Home"
            ? TABS[0]
            : event.key === "End"
              ? TABS[last]
              : undefined;
    if (!target) return;
    event.preventDefault();
    select(target, true);
  };

  const labels: Record<TabId, string> = { write: hero.write.tab, record: hero.record.tab };
  const tabId = (tab: TabId) => `${baseId}-tab-${tab}`;
  const panelId = (tab: TabId) => `${baseId}-panel-${tab}`;

  return (
    <div className="mt-8 md:mt-10">
      <div role="tablist" aria-label={hero.tabsLabel} className="flex gap-2">
        {TABS.map((tab) => {
          const selected = tab === active;
          return (
            <button
              key={tab}
              ref={(node) => {
                if (node) tabRefs.current.set(tab, node);
                else tabRefs.current.delete(tab);
              }}
              type="button"
              role="tab"
              id={tabId(tab)}
              aria-selected={selected}
              aria-controls={panelId(tab)}
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                select(tab, false);
              }}
              onKeyDown={onTabKeyDown}
              className={`ui h-11 flex-1 rounded-full border px-6 transition-colors duration-150 md:h-10 md:flex-none ${
                selected
                  ? "border-ink bg-ink text-page"
                  : "border-line text-ink-soft hover:border-control hover:text-ink"
              }`}
            >
              {labels[tab]}
            </button>
          );
        })}
      </div>

      {/* Both panels share one grid cell and the inactive one is only made invisible, so the box
          keeps the taller panel's height and the page below doesn't jump on a tab switch. */}
      <div className="panel-shadow mt-3 grid rounded-[20px] border border-line bg-surface p-4 md:p-6">
        <div
          role="tabpanel"
          id={panelId("write")}
          aria-labelledby={tabId("write")}
          inert={active !== "write"}
          className={panelClass(active === "write")}
        >
          <form
            method="get"
            action={appLinks.signUp}
            onSubmit={(event) => {
              event.preventDefault();
              window.location.assign(appLinks.handOff({ service: "write", bars }));
            }}
          >
            <input type="hidden" name="service" value="write" />
            <BarBox
              name="bars"
              label={hero.write.label}
              value={bars}
              onValueChange={setBars}
              analysis={live.analysis}
              onFirstFocus={live.load}
              placeholder={barBox.placeholder}
              action={<PrimaryButton>{hero.write.action}</PrimaryButton>}
              example={{
                bars: typing.bars,
                reserve: tracks.map((track) => splitBars(track.text)),
                stopped: typing.stopped,
                animateMarks: typing.animateMarks,
                onStop: typing.stop,
              }}
            />
          </form>
        </div>
        <div
          role="tabpanel"
          id={panelId("record")}
          aria-labelledby={tabId("record")}
          inert={active !== "record"}
          className={panelClass(active === "record")}
        >
          <RecordPanel bars={bars} engineDataUrl={engineDataUrl} />
        </div>
      </div>
    </div>
  );
}

function panelClass(shown: boolean): string {
  return shown ? "min-w-0 [grid-area:1/1]" : "invisible min-w-0 [grid-area:1/1]";
}

function useExampleTyping(tracks: readonly ExampleTrack[], paused: boolean) {
  const [frame, setFrame] = useState(() => firstFrame(tracks));
  const [stopped, setStopped] = useState(false);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    if (paused || stopped || !window.matchMedia(MOTION_OK).matches) return;
    const step = nextFrame(frame, tracks);
    if (!step) return;
    const timer = window.setTimeout(() => {
      setFrame(step.frame);
      setMoved(true);
    }, step.delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [frame, tracks, paused, stopped]);

  const track = tracks[frame.example];
  return {
    bars: track ? visibleBars(track, frame.characters) : [],
    stopped,
    animateMarks: moved,
    stop: () => {
      setStopped(true);
    },
  };
}
