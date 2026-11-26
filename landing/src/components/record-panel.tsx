"use client";

import { useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { barReadout, hero, paceWord, perBeat } from "@/content/home";
import { appLinks, BPM_MAX, BPM_MIN } from "@/lib/app-links";
import { splitBars } from "@/lib/bars";
import type { LiveEngine } from "@/lib/live-engine";
import { addTap, bpmFromTaps, parseBpm } from "@/lib/tempo";
import { PrimaryButton } from "./primary-button";

interface RecordPanelProps {
  bars: string;
  engine: LiveEngine | null;
  onFirstUse: () => void;
}

export function RecordPanel({ bars, engine, onFirstUse }: RecordPanelProps) {
  const id = useId();
  const [bpmText, setBpmText] = useState("");
  const taps = useRef<number[]>([]);
  const bpm = parseBpm(bpmText);
  const analysis = useMemo(
    () => (engine ? engine.analyze(splitBars(bars), bpm) : null),
    [engine, bars, bpm],
  );
  const filled = (analysis ?? []).filter((bar) => bar.text.trim());

  const onTap = (event: MouseEvent<HTMLButtonElement>) => {
    onFirstUse();
    taps.current = addTap(taps.current, event.timeStamp);
    const tapped = bpmFromTaps(taps.current);
    if (tapped !== null) setBpmText(String(tapped));
  };

  return (
    <form
      method="get"
      action={appLinks.signUp}
      onSubmit={(event) => {
        event.preventDefault();
        window.location.assign(
          appLinks.handOff({ service: "record", bars, ...(bpm === null ? {} : { bpm }) }),
        );
      }}
      className="flex flex-col gap-5 md:flex-row md:items-end md:gap-6"
    >
      <input type="hidden" name="service" value="record" />
      <input type="hidden" name="bars" value={bars} />
      <div className="shrink-0">
        <label htmlFor={`${id}-bpm`} className="ui mb-2 block text-ink-soft">
          {hero.record.bpmLabel}
        </label>
        <div className="flex gap-2">
          <input
            id={`${id}-bpm`}
            name="bpm"
            type="number"
            inputMode="numeric"
            min={BPM_MIN}
            max={BPM_MAX}
            step={1}
            value={bpmText}
            onChange={(event) => {
              setBpmText(event.target.value);
            }}
            onFocus={onFirstUse}
            aria-describedby={`${id}-bpm-hint`}
            className="lyric no-spinner h-14 w-28 rounded-[20px] border border-control bg-surface px-5 text-ink tabular-nums outline-none focus:border-ink"
          />
          <button
            type="button"
            onClick={onTap}
            aria-label={hero.record.tapLabel}
            className="ui h-14 rounded-full border border-control px-6 text-ink transition-colors duration-150 hover:border-ink"
          >
            {hero.record.tap}
          </button>
        </div>
        <p id={`${id}-bpm-hint`} className="ui mt-2 min-h-6 text-ink-faint">
          {hero.record.bpmHint}
        </p>
      </div>
      <div className="min-w-0 flex-1 md:mb-8">
        {filled.length === 0 ? (
          <p className="lead">{hero.record.empty}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {filled.map((bar) => {
              const word = bar.pace ? paceWord(bar.pace.tempo) : null;
              return (
                <li
                  key={bar.number}
                  className="readout flex flex-wrap items-baseline gap-x-3 text-ink"
                >
                  <span>{barReadout(bar.number, bar.syllables, perBeat(bar.syllables))}</span>
                  {word ? <span className="text-ink-soft">{word}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <PrimaryButton className="md:mb-8">{hero.record.action}</PrimaryButton>
    </form>
  );
}
