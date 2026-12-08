import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptResult,
  aiUsage,
  dashboardSummary,
  historyPage,
  rhymeResult,
  suggestion as suggestionSchema,
  suggestionPage,
  type Suggestion,
} from "@barz/shared";
import { aiModels } from "../../src/modules/ai/ai.model.js";
import { AiBudgetExceededError } from "../../src/modules/ai/budget.js";
import { aiModule } from "../../src/modules/ai/index.js";
import { expectProblem, type AuthTestApp } from "./auth.harness.js";
import { buildAiTestApp, revisionOf, songWithDraft } from "./ai.harness.js";
import { currentDraft, newArtist, type Artist } from "./songs.harness.js";

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildAiTestApp();
});

afterAll(async () => {
  await ctx.close();
});

const REWRITE_TARGET = { section_id: "verse-001", bar_ids: ["verse-bar-1", "verse-bar-2"] };

async function runTool(artist: Artist, songId: string, body: object) {
  return artist.browser.post(`/songs/${songId}/suggestions`, body);
}

async function rewrite(artist: Artist, songId: string): Promise<Suggestion> {
  const response = await runTool(artist, songId, { tool: "rewrite", target: REWRITE_TARGET });
  expect(response.status).toBe(201);
  return suggestionSchema.parse(response.body);
}

describe("J-AI-08, J-AI-11, J-AI-12, J-AI-14 bar tools", () => {
  it("runs a rewrite into a pending suggestion with engine checks", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const response = await runTool(artist, song.id, { tool: "rewrite", target: REWRITE_TARGET });
    expect(response.status).toBe(201);
    const created = suggestionSchema.parse(response.body);
    expect(response.headers.location).toBe(`/api/v1/songs/${song.id}/suggestions/${created.id}`);
    expect(created).toMatchObject({
      kind: "rewrite",
      source: "tool",
      status: "pending",
      is_stale: false,
    });
    expect(created.original.bars?.map((bar) => bar.bar_id)).toEqual(REWRITE_TARGET.bar_ids);
    expect(created.directions.length).toBeGreaterThan(0);
    expect(created.directions[0]?.checks?.syllables.length).toBeGreaterThan(0);

    const pending = await artist.browser.get(`/songs/${song.id}/suggestions?status=pending`);
    expect(suggestionPage.parse(pending.body).items.map((item) => item.id)).toEqual([created.id]);
    const rejected = await artist.browser.get(`/songs/${song.id}/suggestions?status=rejected`);
    expect(suggestionPage.parse(rejected.body).items).toEqual([]);
  });

  it("runs titles, concept, structure, continue, hook and feedback", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const cases = [
      { tool: "titles", target: {}, status: "pending" },
      { tool: "concept", target: {}, status: "pending" },
      { tool: "structure", target: {}, status: "pending" },
      { tool: "continue", target: { section_id: "verse-001" }, status: "pending" },
      { tool: "hook", target: {}, status: "pending" },
      { tool: "feedback", target: { scope: "song" }, status: "info" },
      { tool: "flow_feedback", target: { section_id: "verse-001" }, status: "info" },
    ];
    for (const { tool, target, status } of cases) {
      const response = await runTool(artist, song.id, { tool, target });
      expect({ tool, status: response.status }).toEqual({ tool, status: 201 });
      expect(suggestionSchema.parse(response.body).status).toBe(status);
    }
  });

  it("writes a full verse that lands as a new verse section, and refuses one under 8 bars", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const response = await runTool(artist, song.id, { tool: "verse", target: {} });
    expect(response.status).toBe(201);
    const created = suggestionSchema.parse(response.body);
    expect(created).toMatchObject({ kind: "verse", status: "pending" });
    const lines = created.directions[0]?.lines ?? [];
    expect(lines.length).toBeGreaterThan(0);

    const revision = await revisionOf(artist, song.id);
    const accepted = await artist.browser.post(
      `/songs/${song.id}/suggestions/${created.id}/accept`,
      { direction_index: 0, expected_revision: revision },
    );
    expect(accepted.status).toBe(200);
    const { draft } = acceptResult.parse(accepted.body);
    const added = draft.sections.find((section) =>
      section.bars.some((bar) => bar.text === lines[0]),
    );
    expect(added?.type).toBe("verse");
    expect(added?.bars.map((bar) => bar.text)).toEqual(lines);

    expectProblem(
      await runTool(artist, song.id, { tool: "verse", target: {}, options: { bar_count: 6 } }),
      400,
      "validation_failed",
    );
  });

  it("rejects targets that aren't in the saved draft, and other artists' songs", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const missing = await runTool(artist, song.id, {
      tool: "rewrite",
      target: { section_id: "verse-001", bar_ids: ["not-a-bar-01"] },
    });
    expectProblem(missing, 409, "target_not_found");
    const gap = await runTool(artist, song.id, {
      tool: "rewrite",
      target: { section_id: "verse-001", bar_ids: ["verse-bar-1", "verse-bar-3"] },
    });
    expectProblem(gap, 409, "target_not_found");
    expectProblem(
      await runTool(artist, song.id, { tool: "rewrite", target: {} }),
      400,
      "validation_failed",
    );

    const created = await rewrite(artist, song.id);
    const other = await newArtist(ctx);
    expectProblem(await runTool(other, song.id, { tool: "titles", target: {} }), 404, "not_found");
    expectProblem(
      await other.browser.get(`/songs/${song.id}/suggestions/${created.id}`),
      404,
      "not_found",
    );
    expectProblem(await other.browser.get(`/songs/${song.id}/suggestions`), 404, "not_found");
    expectProblem(await ctx.agent().get(`/songs/${song.id}/suggestions`), 401, "unauthenticated");
  });

  it("maps refusals, broken output and outages to their problems", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const withInstruction = (instruction: string) =>
      runTool(artist, song.id, { tool: "titles", target: {}, options: { instruction } });
    expectProblem(await withInstruction("[[fail:refusal]]"), 422, "ai_refused");
    expectProblem(await withInstruction("[[fail:invalid]]"), 502, "ai_invalid_output");
    const outage = await withInstruction("[[fail:overload]]");
    expectProblem(outage, 503, "ai_unavailable");
    expect(outage.headers["retry-after"]).toBeDefined();
    const draft = await currentDraft(artist, song.id);
    expect(draft.draft.sections[0]?.bars[0]?.text).toBe(
      "Raaste mushkil the, par maine seekha street pe",
    );
  });
});

describe("J-AI-10, J-AI-11 accept, edit and reject", () => {
  it("accepts a direction into the draft, once, and shows it in history and the dashboard", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const created = await rewrite(artist, song.id);
    const revision = await revisionOf(artist, song.id);
    const accepted = await artist.browser.post(
      `/songs/${song.id}/suggestions/${created.id}/accept`,
      {
        direction_index: 0,
        expected_revision: revision,
      },
    );
    expect(accepted.status).toBe(200);
    const result = acceptResult.parse(accepted.body);
    expect(result.suggestion.status).toBe("accepted");
    expect(result.revision).toBeGreaterThan(revision);
    const lines = created.directions[0]?.lines ?? [];
    expect(result.draft.sections[0]?.bars.slice(0, lines.length).map((bar) => bar.text)).toEqual(
      lines,
    );

    expectProblem(
      await artist.browser.post(`/songs/${song.id}/suggestions/${created.id}/accept`, {
        direction_index: 0,
        expected_revision: result.revision,
      }),
      409,
      "suggestion_resolved",
    );
    const history = historyPage.parse((await artist.browser.get(`/songs/${song.id}/history`)).body);
    expect(
      history.items.some((item) => item.type === "suggestion" && item.suggestion_id === created.id),
    ).toBe(true);
    const dashboard = dashboardSummary.parse((await artist.browser.get("/dashboard")).body);
    expect(dashboard.stats.ideas_kept).toBe(1);
  });

  it("stores edited lines as edited, and refuses a stale revision", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const created = await rewrite(artist, song.id);
    const revision = await revisionOf(artist, song.id);
    const stale = await artist.browser.post(`/songs/${song.id}/suggestions/${created.id}/accept`, {
      direction_index: 0,
      expected_revision: revision - 1,
    });
    expectProblem(stale, 409, "revision_conflict");
    const edited = await artist.browser.post(`/songs/${song.id}/suggestions/${created.id}/accept`, {
      direction_index: 0,
      edited_lines: ["Meri jeet ka swaad, har haar ke baad", "Street se seekha, ab beat pe aabaad"],
      expected_revision: revision,
    });
    expect(edited.status).toBe(200);
    const result = acceptResult.parse(edited.body);
    expect(result.suggestion.status).toBe("edited");
    expect(result.draft.sections[0]?.bars[1]?.text).toBe("Street se seekha, ab beat pe aabaad");
  });

  it("rejects with a reason, idempotently, and accepts a title into the song", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const created = await rewrite(artist, song.id);
    const path = `/songs/${song.id}/suggestions/${created.id}`;
    const rejected = await artist.browser.post(`${path}/reject`, { reason: "forced_rhyme" });
    expect(suggestionSchema.parse(rejected.body)).toMatchObject({
      status: "rejected",
      reject_reason: "forced_rhyme",
    });
    expect((await artist.browser.post(`${path}/reject`, {})).status).toBe(200);
    expectProblem(
      await artist.browser.post(`${path}/accept`, { direction_index: 0, expected_revision: 1 }),
      409,
      "suggestion_resolved",
    );

    const titles = suggestionSchema.parse(
      (await runTool(artist, song.id, { tool: "titles", target: {} })).body,
    );
    const title = titles.directions[0]?.title;
    const accepted = await artist.browser.post(
      `/songs/${song.id}/suggestions/${titles.id}/accept`,
      {
        direction_index: 0,
        expected_revision: await revisionOf(artist, song.id),
      },
    );
    expect(accepted.status).toBe(200);
    expect((await artist.browser.get(`/songs/${song.id}`)).body).toMatchObject({ title });
  });
});

describe("J-AI-13, J-AI-17 rhymes, usage and the budget", () => {
  it("returns only engine-verified rhymes and shows the budget", async () => {
    const artist = await newArtist(ctx);
    const response = await artist.browser.post("/ai/rhymes", { query: "jeet" });
    expect(response.status).toBe(200);
    for (const item of rhymeResult.parse(response.body).items) {
      expect(["perfect", "slant"]).toContain(item.kind);
    }
    expectProblem(await artist.browser.post("/ai/rhymes", { query: "" }), 400, "validation_failed");
    const usage = aiUsage.parse((await artist.browser.get("/ai/usage")).body);
    expect(usage).toMatchObject({ available: true, provider: "stub", paused: false });
    expect(usage.used_pct).toBeGreaterThan(0);
    expectProblem(await ctx.agent().get("/ai/usage"), 401, "unauthenticated");
  });

  it("stops AI for the day once the budget is spent", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const large = await runTool(artist, song.id, {
      tool: "titles",
      target: {},
      options: { instruction: "[[usage:large]]" },
    });
    expect(large.status).toBe(201);
    const blocked = await runTool(artist, song.id, { tool: "titles", target: {} });
    expectProblem(blocked, 429, "ai_budget_exceeded");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(aiUsage.parse((await artist.browser.get("/ai/usage")).body).used_pct).toBe(100);
    const other = await newArtist(ctx);
    expect((await other.browser.get("/ai/usage")).status).toBe(200);
  });

  it("lets no more parallel calls through than the cap allows", async () => {
    const artist = await newArtist(ctx);
    const { budget } = aiModule(ctx.core);
    const quarterOfCap = (ctx.config.ai.dailyBudgetUsd * 1_000_000) / 4;
    const now = ctx.fakes.clock.now();
    const holds = await Promise.allSettled(
      Array.from({ length: 10 }, () => budget.reserve(artist.id, quarterOfCap, now)),
    );
    expect(holds.filter((hold) => hold.status === "fulfilled")).toHaveLength(4);
    for (const hold of holds) {
      if (hold.status === "rejected") {
        expect(hold.reason).toBeInstanceOf(AiBudgetExceededError);
      }
    }
  });
});

describe("J-AI-20 deleting a song removes its AI data", () => {
  it("purges messages and suggestions with the song", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const created = await rewrite(artist, song.id);
    expect((await artist.browser.delete(`/songs/${song.id}`)).status).toBe(204);
    await ctx.core.jobs.runUntilIdle();
    const { suggestions } = aiModels(ctx.db);
    expect(await suggestions.exists({ _id: created.id })).toBeNull();
  });
});
