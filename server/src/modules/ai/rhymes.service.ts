import type { RhymeRequest, RhymeResult } from "@barz/shared";
import type { Engine } from "@barz/shared/engine";
import type { Claude } from "./claude.js";
import { lyricEngine } from "../../core/text/lyric-engine.js";
import { rhymesOutput, type RhymesOutput } from "./prompts/schemas.js";
import { RHYMES_SPEC } from "./prompts/tools.js";
import type { SongInput } from "./song-input.js";

type Candidate = RhymeResult["items"][number];

const KEPT_KINDS: ReadonlySet<string> = new Set(["perfect", "slant"]);
const MULTI_CHAIN = 2;
const SINGLE_LANGUAGE_PCT = 80;
const MAX_CHAIN = 4;

function languageOf(engine: Engine, text: string): Candidate["lang"] {
  if (engine.detectScript(text) === "urdu") {
    return "ur";
  }
  const mix = engine.languageMix([text]);
  if (mix.en_pct >= SINGLE_LANGUAGE_PCT) return "en";
  if (mix.ru_pct >= SINGLE_LANGUAGE_PCT) return "ru";
  return "mixed";
}

function passesFilter(candidate: Candidate, filter: RhymeRequest["filter"]): boolean {
  switch (filter) {
    case "perfect":
      return candidate.kind === "perfect";
    case "slant":
      return candidate.kind === "slant";
    case "multi":
      return candidate.chain >= MULTI_CHAIN;
    case "all":
      return true;
  }
}

// The model proposes phrases; only what the engine scores as a perfect or slant rhyme is returned.
export function verifyRhymes(
  engine: Engine,
  request: RhymeRequest,
  output: RhymesOutput,
): Candidate[] {
  const query = request.query.trim();
  const seen = new Set<string>([query.toLowerCase()]);
  const kept: Candidate[] = [];
  for (const { text } of output.candidates) {
    const phrase = text.trim();
    const key = phrase.toLowerCase();
    if (phrase === "" || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const score = engine.scoreRhyme(query, phrase);
    if (!KEPT_KINDS.has(score.kind)) {
      continue;
    }
    const candidate: Candidate = {
      text: phrase,
      lang: languageOf(engine, phrase),
      dialect: null,
      kind: score.kind,
      score: Math.min(1, Math.max(0, score.score)),
      chain: Math.min(MAX_CHAIN, Math.max(1, score.chain)),
      syllables: engine.syllables(phrase).count,
    };
    if (passesFilter(candidate, request.filter)) {
      kept.push(candidate);
    }
  }
  return kept.sort((a, b) => b.score - a.score).slice(0, request.count);
}

export function createRhymesService(deps: {
  claude: Claude;
  loadSong: (userId: string, songId: string) => Promise<SongInput>;
}) {
  const { claude, loadSong } = deps;
  return {
    async find(userId: string, request: RhymeRequest): Promise<RhymeResult> {
      const song = request.song_id === undefined ? null : await loadSong(userId, request.song_id);
      const engine = song?.engine ?? (await lyricEngine());
      const languages = request.languages ?? song?.song.brief.language_mix.languages ?? [];
      const parts = [
        `<task tool="rhymes">`,
        `Suggest up to ${String(request.count + 10)} words and short phrases that rhyme by sound with "${request.query.replaceAll("<", "‹")}": single words, multi-word phrases and code-switched rhymes across Roman Urdu, Punjabi and English.`,
        "Prefer multi-syllable rhymes and phrases a rapper would actually say. No made-up words.",
      ];
      if (languages.length > 0) parts.push(`Languages: ${languages.join(", ")}.`);
      const mood = song?.song.brief.moods[0];
      if (mood !== undefined) parts.push(`Mood: ${mood}.`);
      if (request.filter === "multi") parts.push("Only multi-syllable rhymes.");
      parts.push("</task>");
      const result = await claude.structured({
        kind: "rhymes",
        userId,
        system: [],
        user: parts.join("\n"),
        schema: rhymesOutput,
        effort: RHYMES_SPEC.effort,
        max_tokens: RHYMES_SPEC.max_tokens,
        timeout_ms: RHYMES_SPEC.timeout_ms,
      });
      return { items: verifyRhymes(engine, request, result.value.output) };
    },
  };
}
