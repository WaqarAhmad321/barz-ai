// Paid: generates old (single pass) and new (writer loop) verses for fixed briefs through a running
// stack, then writes a shuffled blind file and its key. Run on purpose only: `pnpm ai:eval-writer`.
import { randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { suggestion, writerStreamEvent, type BriefInput } from "@barz/shared";

const env = z
  .object({
    EVAL_BASE_URL: z.url().default("http://localhost:3000/api/v1"),
    EVAL_ORIGIN: z.url().default("http://localhost:5173"),
    EVAL_EMAIL: z.email(),
    EVAL_PASSWORD: z.string().min(1),
    EVAL_OUT_DIR: z.string().min(1).default("eval-results"),
  })
  .parse(process.env);

const BAR_COUNT = 16;

const BRIEFS: readonly { title: string; brief: BriefInput }[] = [
  {
    title: "Naukri",
    brief: {
      theme: "Making music at night while the family wants a safe bank job",
      moods: ["introspective"],
    },
  },
  {
    title: "Load Shedding",
    brief: { theme: "Writing bars by a UPS light during load shedding", moods: ["dark"] },
  },
  {
    title: "Result Card",
    brief: { theme: "Failing an exam and telling Ammi", moods: ["melancholic"] },
  },
  {
    title: "Rickshaw",
    brief: { theme: "A rickshaw ride across the city at 2 am", moods: ["chill"] },
  },
  {
    title: "Pehla Show",
    brief: { theme: "The first show: twelve people in the crowd", moods: ["hype"] },
  },
  {
    title: "Visa",
    brief: { theme: "A best friend leaving the country for good", moods: ["melancholic"] },
  },
  {
    title: "Chai Dhaba",
    brief: { theme: "Arguments about the future at the corner dhaba", moods: ["playful"] },
  },
  {
    title: "Streak",
    brief: { theme: "Grinding daily with no views, refusing to quit", moods: ["motivational"] },
  },
  {
    title: "Mohalla",
    brief: {
      theme: "Coming back to the old neighbourhood after making it",
      moods: ["introspective"],
    },
  },
  {
    title: "Screenshot",
    brief: {
      theme: "A breakup that ends with a screenshot sent to the group chat",
      moods: ["aggressive"],
    },
  },
];

let cookie = "";

function parseJson(text: string): unknown {
  return JSON.parse(text);
}

async function api(
  path: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const response = await fetch(`${env.EVAL_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Origin: env.EVAL_ORIGIN,
      ...(cookie === "" ? {} : { Cookie: cookie }),
      ...init.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} answered ${String(response.status)}.`);
  }
  return response;
}

async function signIn(): Promise<void> {
  const response = await api("/auth/sessions", {
    method: "POST",
    body: JSON.stringify({ email: env.EVAL_EMAIL, password: env.EVAL_PASSWORD }),
  });
  cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function createSong(title: string, brief: BriefInput): Promise<string> {
  const response = await api("/songs", { method: "POST", body: JSON.stringify({ title, brief }) });
  return z.object({ id: z.string() }).parse(await response.json()).id;
}

const VERSE = { tool: "verse", target: {}, options: { bar_count: BAR_COUNT, directions: 1 } };

async function singlePass(songId: string): Promise<string[]> {
  const response = await api(`/songs/${songId}/suggestions`, {
    method: "POST",
    body: JSON.stringify(VERSE),
  });
  return suggestion.parse(await response.json()).directions[0]?.lines ?? [];
}

async function writerLoop(songId: string): Promise<string[]> {
  const response = await api(`/songs/${songId}/suggestions`, {
    method: "POST",
    headers: { Accept: "text/event-stream" },
    body: JSON.stringify(VERSE),
  });
  const frames = (await response.text())
    .split("\n\n")
    .filter((frame) => frame.startsWith("event:"));
  for (const frame of frames) {
    const fields = Object.fromEntries(
      frame
        .split("\n")
        .map((line) => [line.slice(0, line.indexOf(": ")), line.slice(line.indexOf(": ") + 2)]),
    );
    const event = writerStreamEvent.parse({
      event: fields.event,
      id: Number(fields.id),
      data: parseJson(String(fields.data)),
    });
    if (event.event === "done") {
      return event.data.suggestion.directions[0]?.lines ?? [];
    }
    if (event.event === "error") {
      throw new Error(`The writer loop failed: ${event.data.code}.`);
    }
  }
  throw new Error("The writer loop stream ended without a result.");
}

await signIn();
const blind: { id: string; title: string; theme: string; a: string[]; b: string[] }[] = [];
const key: { id: string; a: "old" | "new"; b: "old" | "new" }[] = [];
for (const [index, { title, brief }] of BRIEFS.entries()) {
  const songId = await createSong(`${title} (eval)`, brief);
  const [old, next] = await Promise.all([singlePass(songId), writerLoop(songId)]);
  const flip = randomInt(2) === 1;
  const id = `brief-${String(index + 1)}`;
  blind.push({ id, title, theme: brief.theme ?? "", a: flip ? next : old, b: flip ? old : next });
  key.push({ id, a: flip ? "new" : "old", b: flip ? "old" : "new" });
  process.stdout.write(`${id} done\n`);
}
mkdirSync(env.EVAL_OUT_DIR, { recursive: true });
writeFileSync(`${env.EVAL_OUT_DIR}/writer-blind.json`, `${JSON.stringify(blind, null, 2)}\n`);
writeFileSync(`${env.EVAL_OUT_DIR}/writer-key.json`, `${JSON.stringify(key, null, 2)}\n`);
process.stdout.write(
  `Wrote ${env.EVAL_OUT_DIR}/writer-blind.json; keep writer-key.json closed until judged.\n`,
);
