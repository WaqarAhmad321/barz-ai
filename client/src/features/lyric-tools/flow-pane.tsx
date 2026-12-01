import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type {
  FinderFilter,
  FinderLanguage,
  FinderSyllables,
  RhymeCandidate,
  SectionResult,
} from "@barz/shared/engine";
import { cn } from "@/shared/lib/utils";
import { useStudio } from "@/shared/studio/studio-context";
import type { FlowPaneProps } from "@/shared/studio/slots";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { engineClient } from "./engine/engine-client";
import { caretWord } from "./lib/caret-word";
import { slotColour, useLyricLayer } from "./lyric-layer-context";

const PATTERN_LABELS: Record<string, string> = {
  couplets: "Couplets (AABB)",
  alternate: "Alternate (ABAB)",
  monorhyme: "Monorhyme",
  enclosed: "Enclosed (ABBA)",
  free: "Free",
};

const FILTERS: { value: FinderFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "perfect", label: "Perfect" },
  { value: "slant", label: "Slant" },
  { value: "multi", label: "Multi" },
];

const SYLLABLE_OPTIONS: FinderSyllables[] = ["any", 1, 2, 3, "4+"];
const LANGUAGES: readonly FinderLanguage[] = ["ru", "en"];
const LANGUAGE_LABELS: Record<FinderLanguage, string> = { ru: "Urdu & Punjabi", en: "English" };
const RESULT_LIMIT = 40;

function SectionFlow({ section, title }: { section: SectionResult; title: string }) {
  const studio = useStudio();
  const layer = useLyricLayer();
  const max = Math.max(1, ...section.metrics.syllables);
  const written = section.bars.filter((bar) => bar.text.trim() !== "");
  if (written.length === 0) {
    return null;
  }
  return (
    <section aria-label={title} className="flex flex-col gap-3 border-b border-line pb-4">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="type-ui font-semibold text-ink">{title}</h3>
        <span className="type-label text-ink-soft">
          {PATTERN_LABELS[section.scheme.pattern] ?? section.scheme.pattern}
        </span>
      </header>
      <ol className="flex flex-col gap-1" aria-label={`${title} bars`}>
        {section.bars.map((bar, index) => {
          if (bar.text.trim() === "") {
            return null;
          }
          const family = bar.end?.family_id ?? null;
          const slot = family === null ? null : (layer?.analysis?.slots[family] ?? null);
          const count = bar.syllables.count;
          return (
            <li
              key={bar.id}
              className="grid grid-cols-[2rem_1.25rem_1fr_2.5rem] items-center gap-2"
            >
              <button
                type="button"
                className="text-right type-data text-ink-soft hover:text-ink"
                aria-label={`Go to bar ${String(bar.number)}`}
                onClick={() => {
                  studio.focusBar(bar.id);
                }}
              >
                {bar.number}
              </button>
              <span className="type-data font-semibold" style={{ color: slotColour(slot) }}>
                {section.scheme.letters[index] ?? ""}
              </span>
              <span className="h-2 rounded-full bg-raised" aria-hidden>
                <span
                  className={cn(
                    "block h-2 rounded-full",
                    section.metrics.outliers.includes(index) ? "bg-warning" : "bg-ink-soft",
                  )}
                  style={{ width: `${String(Math.round((count / max) * 100))}%` }}
                />
              </span>
              <span className="text-right type-data text-ink">{count}</span>
            </li>
          );
        })}
      </ol>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 type-label">
        <dt className="text-ink-soft">Median syllables</dt>
        <dd className="text-ink">{section.metrics.median}</dd>
        <dt className="text-ink-soft">Spread</dt>
        <dd className="text-ink">±{section.metrics.std.toFixed(1)}</dd>
        <dt className="text-ink-soft">Rhyme density</dt>
        <dd className="text-ink">{Math.round(section.metrics.rhyme_density * 100)}%</dd>
        {section.pace !== null && (
          <>
            <dt className="text-ink-soft">Pace</dt>
            <dd className="text-ink">
              {section.pace.median_per_beat.toFixed(1)} per beat ·{" "}
              {section.pace.median_rate.toFixed(1)}/s
            </dd>
          </>
        )}
      </dl>
      {section.notes.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {section.notes.map((note) => (
            <li key={`${note.kind}-${note.bars.join(",")}`}>
              <button
                type="button"
                className={cn(
                  "text-left type-body",
                  note.severity === "warn"
                    ? "text-warning"
                    : note.severity === "praise"
                      ? "text-success"
                      : "text-ink",
                )}
                onClick={() => {
                  const target = section.bars.find((bar) => note.bars.includes(bar.number));
                  if (target !== undefined) {
                    studio.focusBar(target.id);
                  }
                }}
              >
                {note.text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="ghost"
        size="dense"
        className="self-start"
        onClick={() => {
          studio.openPanel("cowriter", {
            tool_request: {
              tool: "flow_feedback",
              target: {
                section_id: section.id,
                bar_ids: written.map((bar) => bar.id),
                texts: written.map((bar) => bar.text),
              },
            },
          });
        }}
      >
        Ask the co-writer about this flow
      </Button>
    </section>
  );
}

function FlowTab() {
  const layer = useLyricLayer();
  const analysis = layer?.analysis ?? null;
  const written =
    analysis?.sections.some((section) => section.bars.some((bar) => bar.text.trim() !== "")) ??
    false;
  if (analysis === null) {
    return <p className="type-body text-ink-soft">Reading your bars…</p>;
  }
  if (!written) {
    return <p className="type-body text-ink-soft">Write a few bars to see the flow.</p>;
  }
  const counts = new Map<string, number>();
  return (
    <div className="flex flex-col gap-4">
      {analysis.needs_bpm && <p className="type-label text-ink-soft">Pick a beat to see pace.</p>}
      {analysis.sections.map((section) => {
        const seen = (counts.get(section.type) ?? 0) + 1;
        counts.set(section.type, seen);
        const name =
          section.label !== ""
            ? section.label
            : `${section.type.replace("_", "-")} ${String(seen)}`;
        return (
          <SectionFlow
            key={section.id}
            section={section}
            title={name.charAt(0).toUpperCase() + name.slice(1)}
          />
        );
      })}
    </div>
  );
}

function RhymesTab({ initialQuery }: { initialQuery: string }) {
  const studio = useStudio();
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<FinderFilter>("all");
  const [languages, setLanguages] = useState<FinderLanguage[]>(["ru", "en"]);
  const [syllables, setSyllables] = useState<FinderSyllables>("any");
  const trimmed = query.trim();
  const rhymes = useQuery({
    queryKey: ["lyric-tools", "rhymes", trimmed, filter, languages, syllables],
    queryFn: () =>
      engineClient.findRhymes(trimmed, { filter, languages, syllables, limit: RESULT_LIMIT }),
    enabled: trimmed !== "",
    staleTime: Infinity,
  });

  const insert = (candidate: RhymeCandidate) => {
    const caret = studio.caret();
    if (caret === null) {
      return;
    }
    const bar = studio.draft.sections
      .flatMap((section) => section.bars)
      .find((b) => b.id === caret.bar_id);
    const before = bar?.text.slice(0, caret.at) ?? "";
    const spacer = before === "" || before.endsWith(" ") ? "" : " ";
    studio.insertIntoBar(caret.bar_id, `${spacer}${candidate.text}`, caret.at);
  };

  const result = rhymes.data;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="rhyme-query" className="sr-only">
        Find rhymes for
      </label>
      <Input
        id="rhyme-query"
        value={query}
        placeholder="A word or phrase"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
      />
      <div role="group" aria-label="Kind" className="flex flex-wrap gap-1">
        {FILTERS.map((option) => (
          <Button
            key={option.value}
            size="dense"
            variant={filter === option.value ? "ink" : "ghost"}
            aria-pressed={filter === option.value}
            onClick={() => {
              setFilter(option.value);
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {LANGUAGES.map((language) => {
          const on = languages.includes(language);
          return (
            <Button
              key={language}
              size="dense"
              variant={on ? "secondary" : "ghost"}
              aria-pressed={on}
              disabled={on && languages.length === 1}
              onClick={() => {
                setLanguages(
                  on ? languages.filter((l) => l !== language) : [...languages, language],
                );
              }}
            >
              {LANGUAGE_LABELS[language]}
            </Button>
          );
        })}
        <label className="flex items-center gap-1 type-label text-ink-soft">
          Syllables
          <select
            value={String(syllables)}
            onChange={(event) => {
              const picked = SYLLABLE_OPTIONS.find(
                (option) => String(option) === event.target.value,
              );
              setSyllables(picked ?? "any");
            }}
            className="min-h-9 rounded-sm border border-control bg-surface px-1 type-ui text-ink"
          >
            {SYLLABLE_OPTIONS.map((option) => (
              <option key={String(option)} value={String(option)}>
                {option === "any" ? "Any" : String(option)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {result !== undefined && result.key !== "" && (
        <p className="type-label text-ink-soft">Rhymes on “-{result.key}”</p>
      )}
      {rhymes.isFetching && result === undefined && (
        <p className="type-body text-ink-soft">Finding rhymes…</p>
      )}
      {result?.candidates.length === 0 && (
        <p className="type-body text-ink-soft">
          No rhymes by sound for “{trimmed}”. Try the word's stem or switch filters.
        </p>
      )}
      <ul aria-label="Rhymes" className="flex flex-col">
        {result?.candidates.map((candidate) => (
          <li key={`${candidate.text}-${candidate.lang}`}>
            <button
              type="button"
              title={candidate.reason}
              onClick={() => {
                insert(candidate);
              }}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-sm px-2 text-left hover:bg-raised"
            >
              <span className="type-ui text-ink">{candidate.text}</span>
              <span className="flex items-center gap-2 type-label text-ink-soft">
                <span>{candidate.kind}</span>
                <span>{candidate.syllables} syl</span>
                <span className="rounded-full border border-line px-1.5">
                  {candidate.dialect ?? candidate.lang}
                </span>
                {candidate.rare && <span>rare</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FlowPane({ tab, query, onTabChange }: FlowPaneProps) {
  const studio = useStudio();
  return (
    <div className="flex flex-col gap-4 p-4">
      <div role="tablist" aria-label="Flow and rhymes" className="flex gap-1">
        {(["flow", "rhymes"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => {
              onTabChange(name);
            }}
            className={cn(
              "min-h-9 rounded-sm px-3 type-ui",
              tab === name ? "bg-raised text-ink" : "text-ink-soft hover:text-ink",
            )}
          >
            {name === "flow" ? "Flow" : "Rhymes"}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "flow" ? (
          <FlowTab />
        ) : (
          <RhymesTab
            key={query ?? ""}
            initialQuery={query ?? caretWord(studio.draft, studio.caret())}
          />
        )}
      </div>
    </div>
  );
}
