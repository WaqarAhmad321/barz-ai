import { describe, expect, it } from "vitest";
import { createEngine, type DraftInput } from "../../src/engine/index.js";
import { loadPacks } from "./helpers.js";
import { p95, songOf } from "./song-fixture.js";

const INCREMENTAL_BUDGET_MS = 8;
const FULL_BUDGET_MS = 50;
const FINDER_BUDGET_MS = 30;
const SONG_MAX_BUDGET_MS = 200;
const TYPED = "Sheher ki galiyon mein meri awaaz ka zor";
/** Each keystroke counts at its fastest of three identical typing runs, so a test worker pre-empted by its neighbours does not count as engine time. */
const REPEATS = 3;

function typedInto(song: DraftInput, length: number): DraftInput {
  return {
    sections: song.sections.map((section, sectionIndex) =>
      sectionIndex !== 1
        ? section
        : {
            ...section,
            bars: section.bars.map((bar, barIndex) =>
              barIndex === 5 ? { ...bar, text: TYPED.slice(0, length) } : bar,
            ),
          },
    ),
  };
}

describe("performance budgets (FR-LYR-19, §9)", () => {
  const engine = createEngine(loadPacks());
  const song = songOf(64);

  it(`re-analyses a keystroke on a 64-bar song within ${INCREMENTAL_BUDGET_MS} ms p95`, () => {
    const keystrokes = Array.from({ length: TYPED.length }, (_, index) =>
      typedInto(song, index + 1),
    );
    const runs = Array.from({ length: REPEATS }, () => {
      const cache = engine.createAnalysisCache();
      let previous = engine.analyzeLyrics(song, { cache, bpm: 92 });
      return keystrokes.map((next) => {
        const started = performance.now();
        previous = engine.analyzeLyrics(next, { cache, previous, bpm: 92 });
        return performance.now() - started;
      });
    });
    const fastest = keystrokes.map((_, index) =>
      Math.min(...runs.map((run) => run[index] ?? Number.POSITIVE_INFINITY)),
    );
    expect(p95(fastest)).toBeLessThanOrEqual(INCREMENTAL_BUDGET_MS);
  });

  it(`recomputes the 64-bar song from scratch within ${FULL_BUDGET_MS} ms p95`, () => {
    engine.analyzeLyrics(song, { cache: engine.createAnalysisCache() });
    const samples: number[] = [];
    for (let run = 0; run < 15; run++) {
      const started = performance.now();
      engine.analyzeLyrics(song, { cache: engine.createAnalysisCache(), bpm: 92 });
      samples.push(performance.now() - started);
    }
    expect(p95(samples)).toBeLessThanOrEqual(FULL_BUDGET_MS);
  });

  it(`finds rhymes for a word within ${FINDER_BUDGET_MS} ms p95`, () => {
    const queries = [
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
    engine.findRhymes("warm");
    const samples = queries.map((query) => {
      const started = performance.now();
      engine.findRhymes(query);
      return performance.now() - started;
    });
    expect(p95(samples)).toBeLessThanOrEqual(FINDER_BUDGET_MS);
  });

  it(`analyses a song at the draft maximum (400 bars) within ${SONG_MAX_BUDGET_MS} ms`, () => {
    const largest = songOf(400, 10);
    engine.analyzeLyrics(largest, { cache: engine.createAnalysisCache() });
    const started = performance.now();
    engine.analyzeLyrics(largest, { cache: engine.createAnalysisCache() });
    expect(performance.now() - started).toBeLessThan(SONG_MAX_BUDGET_MS);
  });
});
