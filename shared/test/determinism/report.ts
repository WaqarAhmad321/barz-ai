import {
  createEngine,
  loadEngineData,
  type DraftInput,
  type Engine,
} from "../../src/engine/index.js";
import { sha256Hex } from "../../src/engine/sha256.js";
import { songOf } from "../engine/song-fixture.js";

const QUERIES = ["zindagi", "kudi", "karna", "yaar", "dil", "raat", "street pe", "sun", "money"];
const PAIRS: readonly (readonly [string, string])[] = [
  ["jeet", "street"],
  ["zindagi", "bandagi"],
  ["dil", "deal"],
  ["bhai", "high"],
  ["karna", "dekhna"],
  ["shehar", "شہر"],
];
const WORDS = ["hai", "he", "mein", "mei", "kudi", "pyaaaar", "skrrt", "dil-e-nadaan", "I’m"];
const MIXED: DraftInput = {
  sections: [
    {
      id: "v1",
      type: "verse",
      bars: [
        { id: "b1", text: "Raaste mushkil the, par maine seekha street pe" },
        { id: "b2", text: "Har mushkil ke baad milti hai jeet pe" },
        { id: "b3", text: "Kudi di gall, sohni di chaal" },
        { id: "b4", text: "شہر کی روشنی" },
      ],
    },
  ],
};

function line(name: string, value: unknown): string {
  const json = JSON.stringify(value);
  return `${name}\t${String(json.length)}\t${sha256Hex(json)}`;
}

function cases(engine: Engine, prefix: string): string[] {
  const song = songOf(64);
  const analysis = engine.analyzeLyrics(song, { bpm: 92 });
  const contract = engine.rhymeContract(analysis, {
    kind: "replace",
    section_id: "s0",
    bar_ids: ["b3"],
  });
  return [
    line(`${prefix} analysis 64`, analysis),
    line(`${prefix} analysis 400`, engine.analyzeLyrics(songOf(400, 10), { bpm: 120 })),
    line(`${prefix} analysis mixed`, engine.analyzeLyrics(MIXED)),
    line(
      `${prefix} finder`,
      QUERIES.map((query) => engine.findRhymes(query)),
    ),
    line(
      `${prefix} scores`,
      PAIRS.map(([a, b]) => engine.scoreRhyme(a, b)),
    ),
    line(
      `${prefix} pronounce`,
      WORDS.map((word) => engine.pronounce(word)),
    ),
    line(`${prefix} contract`, contract),
    line(
      `${prefix} check`,
      engine.checkRhymes({ contract, lines: ["Galiyon mein bhi meri jeet"] }),
    ),
    line(`${prefix} wordplay`, engine.wordplayCandidates(analysis)),
    line(`${prefix} mix`, engine.languageMix(analysis)),
  ];
}

/** One line per engine call with its output's length and sha256, the same text in Node and in the browser (FR-LYR-23). */
export function determinismReport(bundle: string): string {
  const packs = createEngine(loadEngineData(bundle));
  return [...cases(packs, "packs"), ...cases(createEngine(), "rules")].join("\n");
}
