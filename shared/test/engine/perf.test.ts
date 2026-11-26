import { readFileSync } from "node:fs";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  createEngine,
  findRhymes,
  loadEngineData,
  type DraftInput,
} from "../../src/engine/index.js";
import { bundlePath, loadPacks } from "./helpers.js";
import { p95, songOf, wideSongOf } from "./song-fixture.js";

const INCREMENTAL_BUDGET_MS = 8;
const FULL_BUDGET_MS = 50;
const FINDER_BUDGET_MS = 30;
const SONG_MAX_WARM_BUDGET_MS = 200;
const SONG_MAX_COLD_BUDGET_MS = 300;
const WIDE_VOCABULARY = 4_000;
const HEAP_BUDGET_MB = 40;
const FULL_RUNS = 20;
const SONG_MAX_RUNS = 8;
const COLD_RUNS = 8;
const BYTES_PER_MB = 1024 * 1024;
/** Three lines typed a key at a time into three sections, so the p95 rests on 120 keystrokes. */
const TYPED_LINES = [
  { section: 1, text: "Sheher ki galiyon mein meri awaaz ka zor" },
  { section: 2, text: "Pind di mitti vich ugeya mera naam" },
  { section: 3, text: "Late night sessions, pen pe pura control" },
];
const FINDER_QUERIES = [
  "jeet",
  "yaar",
  "zindagi",
  "raat",
  "shor",
  "dil",
  "khwab",
  "aag",
  "street",
  "money",
  "pyaar",
  "kahani",
  "flow",
  "beat",
  "jaan",
  "sheher",
  "hustle",
  "baat",
  "dard",
  "more",
];

function typedInto(song: DraftInput, section: number, text: string): DraftInput {
  return {
    sections: song.sections.map((current, sectionIndex) =>
      sectionIndex !== section
        ? current
        : {
            ...current,
            bars: current.bars.map((bar, barIndex) => (barIndex === 5 ? { ...bar, text } : bar)),
          },
    ),
  };
}

function timed(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function report(label: string, value: number, budget: number, unit = "ms"): void {
  process.stdout.write(
    `[bench] ${label.padEnd(52)} ${value.toFixed(1).padStart(7)} ${unit} (budget ${String(budget)} ${unit})\n`,
  );
}

function isCallable(value: unknown): value is () => void {
  return typeof value === "function";
}

/** Forces a full collection so heap figures count only live objects; `--expose-gc` is set at runtime. */
function collectedHeapBytes(): number {
  setFlagsFromString("--expose-gc");
  const gc: unknown = runInNewContext("gc");
  if (isCallable(gc)) {
    gc();
    gc();
  }
  return process.memoryUsage().heapUsed;
}

describe("performance budgets (FR-LYR-19, §9, NFR-PERF-03)", () => {
  const engine = createEngine(loadPacks());
  const song = songOf(64);
  const largest = songOf(400, 10);

  it(`re-analyses a keystroke on a 64-bar song of distinct bars within ${INCREMENTAL_BUDGET_MS} ms p95`, () => {
    const cache = engine.createAnalysisCache();
    let previous = engine.analyzeLyrics(song, { cache, bpm: 92 });
    const samples = TYPED_LINES.flatMap(({ section, text }) =>
      Array.from({ length: text.length }, (_, index) =>
        timed(() => {
          previous = engine.analyzeLyrics(typedInto(song, section, text.slice(0, index + 1)), {
            cache,
            previous,
            bpm: 92,
          });
        }),
      ),
    );
    report("keystroke, 64 distinct bars, p95", p95(samples), INCREMENTAL_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(INCREMENTAL_BUDGET_MS);
  });

  it(`recomputes the 64-bar song from scratch within ${FULL_BUDGET_MS} ms p95`, () => {
    const samples = Array.from({ length: FULL_RUNS }, () =>
      timed(() => engine.analyzeLyrics(song, { cache: engine.createAnalysisCache(), bpm: 92 })),
    );
    report("full recompute, 64 distinct bars, p95", p95(samples), FULL_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(FULL_BUDGET_MS);
  });

  it(`recomputes the 64-bar song on a fresh engine, its memo cold, within ${FULL_BUDGET_MS} ms p95`, () => {
    const samples = Array.from({ length: COLD_RUNS }, () => {
      const cold = createEngine(loadPacks());
      return timed(() => cold.analyzeLyrics(song, { bpm: 92 }));
    });
    report("full recompute, 64 distinct bars, cold memo, p95", p95(samples), FULL_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(FULL_BUDGET_MS);
  });

  it(`analyses 400 distinct bars on a fresh engine within ${SONG_MAX_COLD_BUDGET_MS} ms p95`, () => {
    const samples = Array.from({ length: COLD_RUNS }, () => {
      const cold = createEngine(loadPacks());
      return timed(() => cold.analyzeLyrics(largest, { bpm: 92 }));
    });
    report("full recompute, 400 distinct bars, cold, p95", p95(samples), SONG_MAX_COLD_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(SONG_MAX_COLD_BUDGET_MS);
  });

  it(`analyses a song at the draft maximum (400 distinct bars) within ${SONG_MAX_WARM_BUDGET_MS} ms p95, memo warm`, () => {
    const samples = Array.from({ length: SONG_MAX_RUNS }, () =>
      timed(() => engine.analyzeLyrics(largest, { cache: engine.createAnalysisCache(), bpm: 92 })),
    );
    report("full recompute, 400 distinct bars, warm, p95", p95(samples), SONG_MAX_WARM_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(SONG_MAX_WARM_BUDGET_MS);
  });

  describe("400 bars of thousands of distinct pack words", () => {
    const words = [...loadPacks().ru.keys()]
      .filter((word) => /^[a-z]{3,}$/u.test(word))
      .slice(0, WIDE_VOCABULARY);
    const wide = wideSongOf(words, 400, 10);

    it(`analyses it on a fresh engine within ${SONG_MAX_COLD_BUDGET_MS} ms p95`, () => {
      const samples = Array.from({ length: COLD_RUNS }, () => {
        const cold = createEngine(loadPacks());
        return timed(() => cold.analyzeLyrics(wide, { bpm: 92 }));
      });
      report("full recompute, 400 wide bars, cold, p95", p95(samples), SONG_MAX_COLD_BUDGET_MS);
      expect(p95(samples)).toBeLessThanOrEqual(SONG_MAX_COLD_BUDGET_MS);
    });

    it(`analyses it with a warm memo within ${SONG_MAX_WARM_BUDGET_MS} ms p95`, () => {
      const warm = createEngine(loadPacks());
      warm.analyzeLyrics(wide, { bpm: 92 });
      const samples = Array.from({ length: SONG_MAX_RUNS }, () =>
        timed(() => warm.analyzeLyrics(wide, { cache: warm.createAnalysisCache(), bpm: 92 })),
      );
      report("full recompute, 400 wide bars, warm, p95", p95(samples), SONG_MAX_WARM_BUDGET_MS);
      expect(p95(samples)).toBeLessThanOrEqual(SONG_MAX_WARM_BUDGET_MS);
    });
  });

  it(`finds rhymes for a word within ${FINDER_BUDGET_MS} ms p95`, () => {
    const fresh = createEngine(loadPacks());
    const samples = FINDER_QUERIES.map((query) => timed(() => fresh.findRhymes(query)));
    report("finder, 20 first queries, p95", p95(samples), FINDER_BUDGET_MS);
    expect(p95(samples)).toBeLessThanOrEqual(FINDER_BUDGET_MS);
  });

  it(`keeps the parsed packs and a 400-bar analysis cache within ${HEAP_BUDGET_MB} MB of heap`, () => {
    const text = readFileSync(bundlePath(), "utf8");
    const before = collectedHeapBytes();
    const data = loadEngineData(text);
    const packs = (collectedHeapBytes() - before) / BYTES_PER_MB;
    const fresh = createEngine(data);
    const cache = fresh.createAnalysisCache();
    fresh.analyzeLyrics(largest, { cache, bpm: 92 });
    for (const query of FINDER_QUERIES) findRhymes(query, data);
    const total = (collectedHeapBytes() - before) / BYTES_PER_MB;
    report("heap, parsed packs", packs, HEAP_BUDGET_MB, "MB");
    report("heap, packs + 400-bar cache + finder", total, HEAP_BUDGET_MB, "MB");
    expect(total).toBeLessThanOrEqual(HEAP_BUDGET_MB);
    expect(fresh.analyzeLyrics(largest, { cache }).sections).toHaveLength(40);
  });
});
