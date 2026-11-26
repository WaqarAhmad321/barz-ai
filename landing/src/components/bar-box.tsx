"use client";

import {
  useEffect,
  useId,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type ReactNode,
} from "react";
import { barBox, barSummary, syllableCount } from "@/content/home";
import { clampBars, MAX_BAR_CHARACTERS, splitBars } from "@/lib/bars";
import type { MarkedBar } from "@/lib/marks";
import { hasUrduScript } from "@/lib/script";
import type { VisibleBar } from "@/lib/typing";
import { RhymeText } from "./rhyme-text";

const SUMMARY_DELAY_MS = 1000;

interface BarBoxProps {
  name: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  analysis: readonly MarkedBar[] | null;
  sharpening: boolean;
  onFirstFocus: () => void;
  placeholder: string;
  action: ReactNode;
  example?: {
    bars: readonly VisibleBar[];
    reserve: readonly (readonly string[])[];
    stopped: boolean;
    animateMarks: boolean;
    onStop: () => void;
  };
}

export function BarBox({
  name,
  label,
  value,
  onValueChange,
  analysis,
  sharpening,
  onFirstFocus,
  placeholder,
  action,
  example,
}: BarBoxProps) {
  const id = useId();
  const [cut, setCut] = useState(false);
  const summary = useDebouncedSummary(analysis);
  const lines = splitBars(value);
  const urdu = hasUrduScript(value);

  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const clamped = clampBars(event.target.value);
    setCut(clamped.cut);
    onValueChange(clamped.text);
  };

  // maxLength would cut a long paste silently, so a paste over the limits is cut here, and said so.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const area = event.currentTarget;
    const pasted = event.clipboardData.getData("text");
    const next =
      area.value.slice(0, area.selectionStart) + pasted + area.value.slice(area.selectionEnd);
    const clamped = clampBars(next);
    if (!clamped.cut) return;
    event.preventDefault();
    setCut(true);
    onValueChange(clamped.text);
  };

  const onFocus = () => {
    onFirstFocus();
    if (example && !example.stopped) example.onStop();
  };

  const notes = [cut ? barBox.cut : null, sharpening && value ? barBox.sharpening : null].filter(
    (note) => note !== null,
  );

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="ui mb-2 block text-ink-soft">
        {label}
      </label>
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:gap-6">
        <div
          className="lyric bar-box min-w-0 flex-1 rounded-[20px] border border-control bg-surface transition-colors duration-150 focus-within:border-ink"
          data-script={urdu ? "urdu" : undefined}
          data-examples={example ? "" : undefined}
          data-examples-stopped={example?.stopped ? "" : undefined}
        >
          {example?.reserve.map((bars) => (
            <BarLines
              key={bars.join("\n")}
              bars={bars.map((text) => ({ text, bar: null }))}
              reserve
            />
          ))}
          <BarLines
            className="bar-mirror"
            bars={lines.map((text, index) => ({ text, bar: analysis?.[index] ?? null }))}
            animateMarks
          />
          <textarea
            id={id}
            name={name}
            value={value}
            onChange={onChange}
            onPaste={onPaste}
            onFocus={onFocus}
            rows={2}
            maxLength={MAX_BAR_CHARACTERS}
            placeholder={placeholder}
            spellCheck={false}
            autoCapitalize="sentences"
            autoComplete="off"
            dir="auto"
            aria-describedby={notes.length > 0 ? `${id}-notes` : undefined}
            className="relative z-10 rounded-[20px] py-5 pr-14 pl-5 outline-none md:py-6 md:pr-32 md:pl-6"
          />
          {example ? (
            <BarLines
              className="bar-example z-20"
              bars={example.bars}
              animateMarks={example.animateMarks}
            />
          ) : null}
        </div>
        {action}
      </div>
      <div id={`${id}-notes`} role="status" className="ui text-ink-soft [&:not(:empty)]:mt-3">
        {notes.length > 0 ? notes.join(" ") : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {summary}
      </p>
    </div>
  );
}

interface BarLinesProps {
  bars: readonly VisibleBar[];
  className?: string;
  reserve?: boolean;
  animateMarks?: boolean;
}

function BarLines({ bars, className = "", reserve = false, animateMarks = false }: BarLinesProps) {
  return (
    <div
      aria-hidden="true"
      className={`py-5 pr-14 pl-5 md:py-6 md:pr-32 md:pl-6 ${reserve ? "invisible" : ""} ${className}`}
    >
      {bars.map(({ text, bar }, index) => (
        // A bar has no identity but its line: the mirror must match the textarea line for line.
        <div key={index} className="relative" dir="auto">
          {bar ? <RhymeText text={text} marks={bar.marks} animate={animateMarks} /> : text}
          {text.length === 0 ? "​" : null}
          {bar && text.trim() ? (
            <span className="data absolute top-[0.4em] -right-10 text-ink-soft md:-right-28 md:w-24 md:text-left">
              <span className="md:hidden">{bar.syllables}</span>
              <span className="hidden md:inline">{syllableCount(bar.syllables)}</span>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function useDebouncedSummary(analysis: readonly MarkedBar[] | null): string {
  const [summary, setSummary] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const bars = analysis ?? [];
      setSummary(
        bars
          .filter((bar) => bar.text.trim())
          .map((bar, index) => barSummary(index + 1, bar.syllables, bar.rhymingWords))
          .join(" "),
      );
    }, SUMMARY_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [analysis]);

  return summary;
}
