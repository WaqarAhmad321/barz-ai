// Sends one Verse request, with BARZ's own instructions, rhyme check and repair round, to Claude
// models and OpenAI's newest GPT model, so their writing can be compared blind. Paid: run it only
// on purpose, with `pnpm --filter @barz/server ai:compare <out.json>`.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { brief as briefSchema, toolOptions } from "@barz/shared";
import { lyricEngine } from "../src/core/text/lyric-engine.js";
import { BASE_SYSTEM } from "../src/modules/ai/prompts/base.js";
import { buildSongContext } from "../src/modules/ai/prompts/context.js";
import { linesOutput, type LinesOutput } from "../src/modules/ai/prompts/schemas.js";
import { taskText } from "../src/modules/ai/prompts/tools.js";
import { repairNotes, verifyLines, VERSE_RHYMED_SHARE } from "../src/modules/ai/verify.js";

const CLAUDE_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"];
const MAX_TOKENS = 16_000;
const BAR_COUNT = 16;
const OPENAI_URL = "https://api.openai.com/v1";
const NOT_FLAGSHIP =
  /mini|nano|audio|realtime|search|image|tts|transcribe|codex|oss|chat-latest|instruct/u;
const REPAIR_TAIL =
  "Rewrite only the failing directions, keeping the same number of lines. Return every direction again, in the same order.";

const modelList = z.object({ data: z.array(z.object({ id: z.string(), created: z.number() })) });
const chatAnswer = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

const songBrief = briefSchema.parse({
  theme: "Making music at night while the family wants a safe job",
  moods: ["introspective", "melancholic"],
  tone: "honest, late night, bite under the pain",
  story:
    "Abbu wants me in a bank job. I write over beats after everyone sleeps. Ammi pretends not to notice the light under my door.",
  notes: null,
  bpm_min: 86,
  bpm_max: 90,
  language_mix: { languages: ["roman_urdu", "english"], balance: "mostly_urdu" },
});

const engine = await lyricEngine();
const analysis = engine.analyzeLyrics({ sections: [] });
const contract = engine.rhymeContract(analysis, {
  kind: "new_section",
  section_type: "verse",
  bar_count: BAR_COUNT,
  min_rhymed_share: VERSE_RHYMED_SHARE,
});
const context = buildSongContext({
  artist: { name: null, languages: ["roman_urdu", "english"], genres: ["hip_hop"] },
  song: {
    title: "Naukri",
    status: "writing",
    brief: songBrief,
    beat: { id: "6b0000000000000000000000", title: "Beat", bpm: 88, key: null, archived_at: null },
  },
  draft: { sections: [] },
  analysis,
});
const user = `${context.text}\n\n${taskText({
  tool: "verse",
  options: toolOptions.parse({}),
  directions: 1,
  target_refs: [],
  section_ref: null,
  after_ref: null,
  bar_count: BAR_COUNT,
  contract,
  bar_ref_of: () => "",
  mood: "introspective",
  avoid: [],
  wordplay: [],
})}`;
const schema = zodOutputFormat(linesOutput).schema;

interface Turn {
  readonly role: "user" | "assistant";
  readonly content: string;
}
type Ask = (turns: readonly Turn[]) => Promise<string>;

interface Result {
  readonly model: string;
  readonly lines: readonly string[];
  readonly rhymes_passed: boolean;
  readonly repaired: boolean;
}

// The app's own loop: one answer, the engine's rhyme check, at most one repair round.
async function writeVerse(model: string, ask: Ask): Promise<Result> {
  const first = await ask([{ role: "user", content: user }]);
  let output: LinesOutput = linesOutput.parse(JSON.parse(first));
  let lines = output.directions[0]?.lines ?? [];
  let check = verifyLines(engine, contract, lines, null);
  let repaired = false;
  if (!check.passed) {
    const notes = repairNotes(0, check, lines);
    const second = await ask([
      { role: "user", content: user },
      { role: "assistant", content: first },
      { role: "user", content: `${notes.join("\n")}\n${REPAIR_TAIL}` },
    ]);
    output = linesOutput.parse(JSON.parse(second));
    lines = output.directions[0]?.lines ?? lines;
    check = verifyLines(engine, contract, lines, null);
    repaired = true;
  }
  return { model, lines, rhymes_passed: check.passed, repaired };
}

function claude(model: string): Ask {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 300_000 });
  return async (turns) => {
    const message = await client.messages
      .stream({
        model,
        max_tokens: MAX_TOKENS,
        system: [{ type: "text", text: BASE_SYSTEM }],
        messages: [...turns],
        thinking: { type: "adaptive" },
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
      })
      .finalMessage();
    return message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  };
}

function openAiKey(): string {
  const key = process.env.OPENAI_API_KEY ?? process.env.OPEN_AI_API_KEY;
  if (key === undefined || key === "") throw new Error("No OpenAI key in the environment.");
  return key;
}

async function newestGpt(key: string): Promise<string> {
  const response = await fetch(`${OPENAI_URL}/models`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!response.ok) throw new Error(`OpenAI models list failed: ${String(response.status)}`);
  const flagship = modelList
    .parse(await response.json())
    .data.filter((model) => model.id.startsWith("gpt-") && !NOT_FLAGSHIP.test(model.id))
    .sort((a, b) => b.created - a.created)[0];
  if (flagship === undefined) throw new Error("No GPT model found.");
  return flagship.id;
}

function openAi(key: string, model: string): Ask {
  return async (turns) => {
    const response = await fetch(`${OPENAI_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_completion_tokens: MAX_TOKENS,
        reasoning_effort: "medium",
        messages: [{ role: "system", content: BASE_SYSTEM }, ...turns],
        response_format: {
          type: "json_schema",
          json_schema: { name: "lines", schema, strict: false },
        },
      }),
    });
    if (!response.ok) {
      throw new Error(
        `OpenAI ${model} failed: ${String(response.status)} ${await response.text()}`,
      );
    }
    return chatAnswer.parse(await response.json()).choices[0]?.message.content ?? "";
  };
}

const [outFile] = process.argv.slice(2);
const key = openAiKey();
const gpt = await newestGpt(key);
const settled = await Promise.allSettled([
  ...CLAUDE_MODELS.map((model) => writeVerse(model, claude(model))),
  writeVerse(gpt, openAi(key, gpt)),
]);
const results = settled.flatMap((item) => {
  if (item.status === "fulfilled") return [item.value];
  console.error(String(item.reason));
  return [];
});
const letters = ["A", "B", "C"];
const blind = results
  .map((result) => ({ result, order: Math.random() }))
  .sort((a, b) => a.order - b.order)
  .map(({ result }, index) => ({ ...result, blind: letters[index] ?? "?" }));
if (outFile !== undefined) writeFileSync(outFile, JSON.stringify(blind, null, 2));
for (const verse of blind) {
  console.log(`\n=== Verse ${verse.blind} ===\n${verse.lines.join("\n")}`);
}
