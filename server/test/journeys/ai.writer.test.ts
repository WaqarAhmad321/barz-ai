import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptResult,
  suggestion as suggestionSchema,
  writerStreamEvent,
  type Suggestion,
  type WriterStreamEvent,
} from "@barz/shared";
import { aiModels } from "../../src/modules/ai/ai.model.js";
import type { AuthTestApp } from "./auth.harness.js";
import { buildAiTestApp, songWithDraft } from "./ai.harness.js";
import { currentDraft, newArtist, type Artist } from "./songs.harness.js";

const GOOD = [
  "Seene mein aag hai, aankhon mein khwaab hai",
  "Har ek qadam pe mera apna hisaab hai",
  "Galiyon ka shor mera pehla saaz hai",
  "Mic pe jo bola woh meri awaaz hai",
];
const HALF = [GOOD[0] ?? "", GOOD[1] ?? "", "Main ghar gaya aur phir so gaya tha", "Sab theek tha"];
const PROSE = [
  "Main subah utha aur phir college gaya tha",
  "Wahan mera dost mila aur phir baat hui thi",
  "Phir hum ghar aaye aur khana khaya tha",
  "Raat ko main so gaya aur phir subah hui thi",
];

const PLAN = {
  angle: "A voice note to the old block",
  turn: "The flex costs him his sleep",
  closing_image: "The mic as a house key",
  couplets: [
    {
      family: "F1",
      end_words: ["khwaab", "hisaab", "jawab"],
      punchline: true,
      internal_rhyme: "aa",
    },
    { family: "F2", end_words: ["saaz", "awaaz", "raaz"], punchline: false, internal_rhyme: "" },
  ],
};

function draft(lines: readonly string[], label: string) {
  return { directions: [{ label, lines, explanation: `${label} angle.` }] };
}

function judgeAll(low: readonly number[]) {
  return {
    drafts: ["A", "B", "C"].map((letter) => ({
      draft: letter,
      bars: [1, 2, 3, 4].map((bar) => ({
        bar,
        score: low.includes(bar) ? 3 : 8,
        note: low.includes(bar) ? "Reads like a diary line." : null,
      })),
    })),
  };
}

function parseWriter(text: string): WriterStreamEvent[] {
  return text
    .split("\n\n")
    .filter((frame) => frame.startsWith("event:"))
    .map((frame) => {
      const fields = Object.fromEntries(
        frame.split("\n").map((line) => {
          const at = line.indexOf(": ");
          return [line.slice(0, at), line.slice(at + 2)];
        }),
      );
      const data: unknown = JSON.parse(String(fields.data));
      return writerStreamEvent.parse({ event: fields.event, id: Number(fields.id), data });
    });
}

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildAiTestApp();
});

afterAll(async () => {
  await ctx.close();
});

function scriptLoop(app: AuthTestApp, options: { judge?: unknown[]; plan?: unknown[] } = {}) {
  const ai = app.fakes.ai;
  ai.clearAnswers();
  ai.answerNext("writer_plan", ...(options.plan ?? [PLAN]));
  ai.answerNext(
    "writer_draft",
    draft(PROSE, "Diary"),
    draft(GOOD, "Voice note"),
    draft(HALF, "Half"),
  );
  ai.answerNext("writer_judge", ...(options.judge ?? [judgeAll([3, 4])]));
  ai.answerNext("writer_rewrite", {
    bars: [
      { bar: 3, text: "Galiyon ka shor mera pehla saaz hai" },
      { bar: 4, text: "Main so gaya tha" },
    ],
  });
}

async function stream(artist: Artist, songId: string, body: object) {
  const response = await artist.browser
    .postText(`/songs/${songId}/suggestions`, body)
    .set("Accept", "text/event-stream");
  return { status: response.status, headers: response.headers, text: String(response.body) };
}

function doneSuggestion(events: readonly WriterStreamEvent[]): Suggestion {
  const last = events.at(-1);
  if (last?.event !== "done") {
    throw new Error(`The stream ended with ${last?.event ?? "nothing"}.`);
  }
  return last.data.suggestion;
}

describe("J-AI-26 writer loop", () => {
  it("streams the stages and stores the winner first, with its scores", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    scriptLoop(ctx);
    const response = await stream(artist, song.id, {
      tool: "verse",
      target: {},
      options: { bar_count: 8 },
    });
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseWriter(response.text);
    expect(events.map((event) => event.event)).toEqual([
      "planning",
      "writing",
      "writing",
      "writing",
      "writing",
      "judging",
      "rewriting",
      "done",
    ]);
    expect(events.map((event) => event.id)).toEqual(events.map((_, index) => index));
    expect(events.find((event) => event.event === "rewriting")?.data).toEqual({ bars: [3, 4] });

    const created = doneSuggestion(events);
    expect(created).toMatchObject({ kind: "verse", status: "pending" });
    expect(created.directions).toHaveLength(3);
    expect(created.directions[0]?.lines?.slice(0, 2)).toEqual(GOOD.slice(0, 2));
    const loop = created.writer_loop;
    expect(loop?.plan?.angle).toBe(PLAN.angle);
    expect(loop?.stages_failed).toEqual([]);
    expect(loop?.judge_model).toBe("claude-opus-5-5");
    const totals = loop?.drafts.map((entry) => entry.total) ?? [];
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    expect(loop?.drafts[0]?.bars.find((bar) => bar.bar === 3)?.note ?? "rewritten").toBeTruthy();
    expect(loop?.rewritten.map((entry) => entry.bar)).toEqual([3, 4]);
    expect(loop?.rewritten.find((entry) => entry.bar === 4)?.kept).toBe(false);

    const loopCalls = ctx.fakes.ai.calls.filter((call) => call.options.kind.startsWith("writer_"));
    const cachedContext = loopCalls.map((call) => {
      const content = call.request.messages[0]?.content;
      const first = Array.isArray(content) ? content[0] : undefined;
      return first?.type === "text" && first.cache_control?.type === "ephemeral"
        ? first.text
        : null;
    });
    expect(cachedContext.every((text) => text !== null && text === cachedContext[0])).toBe(true);
    expect(loopCalls[0]?.options.kind).toBe("writer_plan");
    expect(loopCalls.slice(1, 4).map((call) => call.options.kind)).toEqual([
      "writer_draft",
      "writer_draft",
      "writer_draft",
    ]);

    const judgeCall = ctx.fakes.ai.calls.find((call) => call.options.kind === "writer_judge");
    expect(judgeCall?.options.model).toBe("claude-opus-5-5");

    const fetched = await artist.browser.get(`/songs/${song.id}/suggestions/${created.id}`);
    expect(suggestionSchema.parse(fetched.body).writer_loop).toEqual(loop);

    const draftNow = await currentDraft(artist, song.id);
    const accepted = await artist.browser.post(
      `/songs/${song.id}/suggestions/${created.id}/accept`,
      { direction_index: 0, expected_revision: draftNow.revision },
    );
    expect(accepted.status).toBe(200);
    const result = acceptResult.parse(accepted.body);
    const added = result.draft.sections.at(-1);
    expect(added?.type).toBe("verse");
    expect(added?.bars.map((bar) => bar.text)).toEqual(created.directions[0]?.lines);

    const usage = await aiModels(ctx.db).usage.findOne({ scope: "user" }).lean();
    expect(usage?.reservations).toEqual([]);
  });

  it("runs the loop for a hook and a chorus too", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    for (const tool of ["hook", "chorus"]) {
      scriptLoop(ctx);
      const response = await stream(artist, song.id, {
        tool,
        target: {},
        options: { bar_count: 4 },
      });
      const created = doneSuggestion(parseWriter(response.text));
      expect({ tool, kind: created.kind, drafts: created.writer_loop?.drafts.length }).toEqual({
        tool,
        kind: tool,
        drafts: 3,
      });
    }
  });

  it("keeps the single pass for a request that doesn't ask for a stream", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    ctx.fakes.ai.clearAnswers();
    const before = ctx.fakes.ai.calls.length;
    const response = await artist.browser.post(`/songs/${song.id}/suggestions`, {
      tool: "hook",
      target: {},
    });
    expect(response.status).toBe(201);
    expect(suggestionSchema.parse(response.body).writer_loop).toBeNull();
    const kinds = new Set(ctx.fakes.ai.calls.slice(before).map((call) => call.options.kind));
    expect([...kinds]).toEqual(["hook"]);
  });
});

describe("J-AI-27 writer loop fail-soft", () => {
  it("falls back to the engine ranking when the judge fails", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    scriptLoop(ctx, { judge: [{}, {}] });
    const response = await stream(artist, song.id, {
      tool: "verse",
      target: {},
      options: { bar_count: 8 },
    });
    const created = doneSuggestion(parseWriter(response.text));
    expect(created.writer_loop?.stages_failed).toContain("judge");
    expect(created.writer_loop?.judge_model).toBeNull();
    expect(created.directions[0]?.lines?.slice(0, 2)).toEqual(GOOD.slice(0, 2));
  });

  it("runs the single pass in the stream when the plan fails", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    scriptLoop(ctx, { plan: [{}, {}] });
    const single = {
      directions: [
        { label: "One pass", lines: GOOD, explanation: "Single pass." },
        { label: "Second", lines: GOOD, explanation: "Single pass." },
      ],
    };
    // The four-bar answer misses the eight-bar contract, so the repair round answers too.
    ctx.fakes.ai.answerNext("verse", single, single);
    const response = await stream(artist, song.id, {
      tool: "verse",
      target: {},
      options: { bar_count: 8 },
    });
    const events = parseWriter(response.text);
    expect(events.map((event) => event.event)).toEqual(["planning", "done"]);
    const created = doneSuggestion(events);
    expect(created.writer_loop?.stages_failed).toEqual(["plan"]);
    expect(created.directions[0]?.label).toBe("One pass");
  });

  it("returns the best draft so far when the loop runs out of time", async () => {
    const slow = await buildAiTestApp({ AI_WRITER_TIMEOUT_MS: "1000" });
    try {
      const artist = await newArtist(slow);
      const song = await songWithDraft(artist);
      scriptLoop(slow);
      slow.fakes.ai.delay("writer_judge", 10_000);
      const response = await stream(artist, song.id, {
        tool: "verse",
        target: {},
        options: { bar_count: 8 },
      });
      const events = parseWriter(response.text);
      expect(events.map((event) => event.event)).not.toContain("rewriting");
      const created = doneSuggestion(events);
      expect(created.writer_loop?.stages_failed).toEqual(["judge", "timeout"]);
      expect(created.directions[0]?.lines?.slice(0, 2)).toEqual(GOOD.slice(0, 2));
    } finally {
      await slow.close();
    }
  });
});

describe("J-AI-28 writer loop limits", () => {
  it("holds a realistic share of the daily cap, so a $0.30 day still allows a verse", async () => {
    const modest = await buildAiTestApp({ AI_DAILY_BUDGET_USD: "0.3" });
    try {
      const artist = await newArtist(modest);
      const song = await songWithDraft(artist);
      scriptLoop(modest);
      const response = await stream(artist, song.id, {
        tool: "verse",
        target: {},
        options: { bar_count: 8 },
      });
      expect(response.status).toBe(200);
      expect(doneSuggestion(parseWriter(response.text)).kind).toBe("verse");
    } finally {
      await modest.close();
    }
  });

  it("refuses over budget before any call and hides other artists' songs", async () => {
    const poor = await buildAiTestApp({ AI_DAILY_BUDGET_USD: "0.1" });
    try {
      const artist = await newArtist(poor);
      const song = await songWithDraft(artist);
      const before = poor.fakes.ai.calls.length;
      const response = await stream(artist, song.id, { tool: "verse", target: {} });
      expect(response.status).toBe(429);
      expect(response.headers["content-type"]).toContain("application/problem+json");
      expect(JSON.parse(response.text)).toMatchObject({ code: "ai_budget_exceeded" });
      expect(poor.fakes.ai.calls.length).toBe(before);
    } finally {
      await poor.close();
    }

    const owner = await newArtist(ctx);
    const other = await newArtist(ctx);
    const song = await songWithDraft(owner);
    const hidden = await stream(other, song.id, { tool: "verse", target: {} });
    expect(hidden.status).toBe(404);
  });
});
