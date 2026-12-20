import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DRAFT_BARS_PER_SECTION_MAX, type PocketIntent } from "@barz/shared";
import { STUB_TRIGGERS } from "../../src/core/integrations/ai-stub.js";
import { AiInvalidOutputError } from "../../src/modules/ai/claude.js";
import { AiBudgetExceededError } from "../../src/modules/ai/budget.js";
import { aiModule } from "../../src/modules/ai/index.js";
import { buildTestApp } from "../support/app.js";
import { captureLogger } from "../support/fixtures.js";
import { Browser, type AuthTestApp } from "./auth.harness.js";
import { newArtist, type Artist } from "./songs.harness.js";

const captured = captureLogger();
const SENTINEL = "sentinel-pocket-text-7f3a";
const EMPTY = { text: null, title: null, song_query: null, bars: [], url: null };
let ctx: AuthTestApp;
let artist: Artist;

beforeAll(async () => {
  const app = await buildTestApp({
    sessions: "auth",
    logger: captured.logger,
    env: { TRUST_PROXY_HOPS: "1", LOG_LEVEL: "info" },
  });
  ctx = { ...app, agent: (ip = "203.0.113.10") => new Browser(app.app, ip) };
  artist = await newArtist(ctx);
});

afterAll(async () => {
  await ctx.close();
});

const parse = (text: string, titles: string[] = ["Dhoop"]) =>
  aiModule(ctx.core).parsePocketMessage(artist.id, text, titles);

describe("J-AI-24 pocket parsing", () => {
  it("returns each of the eight intents in the shared shape", async () => {
    const cases: [object, PocketIntent][] = [
      [
        { intent: "save_idea", text: "raat ki train" },
        { intent: "save_idea", text: "raat ki train" },
      ],
      [
        { intent: "new_song", title: "Shehar", bars: ["ek", "do"] },
        { intent: "new_song", title: "Shehar", bars: ["ek", "do"] },
      ],
      [
        { intent: "add_to_song", song_query: "Dhoop", bars: ["teen"] },
        { intent: "add_to_song", song_query: "Dhoop", bars: ["teen"] },
      ],
      [{ intent: "list_songs" }, { intent: "list_songs" }],
      [{ intent: "list_ideas" }, { intent: "list_ideas" }],
      [
        { intent: "beat_link", url: "https://x.example/beat.mp3" },
        { intent: "beat_link", url: "https://x.example/beat.mp3", title: null },
      ],
      [{ intent: "help" }, { intent: "help" }],
      [{ intent: "other" }, { intent: "other" }],
    ];
    for (const [answer, expected] of cases) {
      ctx.fakes.ai.answerNext("pocket_parse", { ...EMPTY, ...answer });
      expect(await parse("kuch bhi")).toEqual(expected);
    }
  });

  it("cuts extra bars and drops a plain http link", async () => {
    const bars = Array.from({ length: DRAFT_BARS_PER_SECTION_MAX + 1 }, (_, i) => `b${String(i)}`);
    ctx.fakes.ai.answerNext("pocket_parse", { ...EMPTY, intent: "new_song", bars });
    const intent = await parse("bars");
    expect(intent.intent === "new_song" ? intent.bars.length : 0).toBe(DRAFT_BARS_PER_SECTION_MAX);

    ctx.fakes.ai.answerNext("pocket_parse", {
      ...EMPTY,
      intent: "beat_link",
      url: "http://x.example/a.mp3",
    });
    expect(await parse("beat")).toEqual({ intent: "other" });
  });

  it("throws on invalid output twice, and refuses over budget or oversized input before calling", async () => {
    ctx.fakes.ai.answerNext(
      "pocket_parse",
      { intent: "save_idea" },
      { ...EMPTY, intent: "add_to_song" },
    );
    await expect(parse("idea")).rejects.toBeInstanceOf(AiInvalidOutputError);
    await expect(parse(`x ${STUB_TRIGGERS.invalid}`)).rejects.toBeInstanceOf(AiInvalidOutputError);

    const calls = ctx.fakes.ai.calls.length;
    await expect(parse("x".repeat(2001))).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      parse(
        "x",
        Array.from({ length: 51 }, () => "t"),
      ),
    ).rejects.toMatchObject({
      code: "validation_failed",
    });

    const broke = await newArtist(ctx);
    const { budget } = aiModule(ctx.core);
    await budget.reserve(broke.id, ctx.config.ai.dailyBudgetUsd * 1_000_000, ctx.fakes.clock.now());
    await expect(
      aiModule(ctx.core).parsePocketMessage(broke.id, "idea x", []),
    ).rejects.toBeInstanceOf(AiBudgetExceededError);
    expect(ctx.fakes.ai.calls.length).toBe(calls);
  });

  it("keeps the message in the user turn only and out of the logs", async () => {
    await parse(`idea ${SENTINEL}`, ["Raat"]);
    const call = ctx.fakes.ai.calls.at(-1);
    expect(call?.options.kind).toBe("pocket_parse");
    expect(JSON.stringify(call?.request.system)).not.toContain(SENTINEL);
    expect(JSON.stringify(call?.request.messages)).toContain(SENTINEL);
    expect(call?.request.output_config?.effort).toBe("low");
    expect(call?.request.max_tokens).toBe(1000);
    expect(captured.output()).not.toContain(SENTINEL);
  });
});
