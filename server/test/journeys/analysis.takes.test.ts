import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  beatMatchList,
  feedbackState,
  take as takeSchema,
  takeAnalysisState,
  takeComparison,
  takePage,
  versionPage,
} from "@barz/shared";
import { AudioBusyError, AudioRejectedError } from "../../src/core/integrations/audio-service.js";
import { analysisModule } from "../../src/modules/analysis/index.js";
import { expectProblem, type AuthTestApp } from "./auth.harness.js";
import { FAKE_TAKE } from "./analysis.harness.js";
import { installAudioFakes, readyBeat, uploadBeat } from "./beats.harness.js";
import {
  buildSongsTestApp,
  createSong,
  draftOf,
  newArtist,
  saveDraft,
  type Artist,
} from "./songs.harness.js";
import { postTake, recordedMetadata, uploadTake } from "./takes.harness.js";

let ctx: AuthTestApp;

const BUSY_RETRY_MS = 5000;
const BEAT_WAIT_MS = 15_000;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
});

afterAll(async () => {
  await ctx.close();
});

const signalRequest = z.object({
  analysis_id: z.string(),
  beat: z.object({ offset_ms: z.number() }).optional(),
});
const alignRequest = z.object({
  bars: z.array(z.object({ ref: z.string(), words: z.array(z.unknown()) })),
});
const deliveryRequest = z.object({
  offset_ms: z.number(),
  grid: z.object({ source: z.string() }).nullable(),
});

function callsTo(path: string, since = 0) {
  return ctx.fakes.audio.calls.slice(since).filter((call) => call.path === path);
}

async function songWithLyrics(artist: Artist) {
  const song = await createSong(artist, { title: "Jeet Pe" });
  await saveDraft(
    artist,
    song.id,
    song.revision,
    draftOf(["Raaste mushkil the", "Haar ke baad hi jeet"]),
  );
  return song;
}

async function recordedTake(artist: Artist, beatId: string, songId: string) {
  const response = await postTake(artist, songId, recordedMetadata({ beatId }));
  expect(response.status).toBe(201);
  return takeSchema.parse(response.body);
}

async function analysisOf(artist: Artist, takeId: string) {
  const response = await artist.browser.get(`/takes/${takeId}/analysis`);
  expect(response.status).toBe(200);
  return takeAnalysisState.parse(response.body);
}

describe("J-ANA-02 take analysis", () => {
  it("runs signal, alignment and delivery against the beat and shows the result", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const since = ctx.fakes.audio.calls.length;
    const created = await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();

    const signal = signalRequest.parse(callsTo("/v1/analyze/take/signal", since)[0]?.body);
    expect(signal.beat?.offset_ms).toBe(created.offset_ms);
    const align = alignRequest.parse(callsTo("/v1/analyze/take/align", since)[0]?.body);
    expect(align.bars.map((bar) => bar.words.length)).toEqual([3, 5]);
    const delivery = deliveryRequest.parse(callsTo("/v1/analyze/take/delivery", since)[0]?.body);
    expect(delivery.grid?.source).toBe("beat");

    const state = await analysisOf(artist, created.id);
    expect(state).toMatchObject({ status: "ready", job: null, progress: null, stale_reasons: [] });
    expect(state.analysis).toMatchObject({
      grid_source: "beat",
      timing_unit: "bars",
      alignment: { method: "ctc", failure_reason: null },
      summary: { pocket_ms: FAKE_TAKE.pocketMs },
      bleed: { detected: false },
    });
    expect(state.analysis?.bars.map((bar) => bar.ref)).toEqual(align.bars.map((bar) => bar.ref));
    expect(state.analysis?.data_file_id).not.toBeNull();

    const list = takePage.parse((await artist.browser.get(`/songs/${song.id}/takes`)).body);
    expect(list.items[0]?.analysis).toEqual({
      status: "ready",
      pocket_ms: FAKE_TAKE.pocketMs,
      tightness_ms: 18,
      quality_warnings: 1,
    });
  });
});

describe("J-ANA-05 stale results re-run only what changed", () => {
  it("re-times on a nudge, re-aligns on new lyrics and keeps the shared data file", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const created = await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    const first = await analysisOf(artist, created.id);

    let since = ctx.fakes.audio.calls.length;
    const nudged = takeSchema.parse(
      (await artist.browser.patch(`/takes/${created.id}`, { nudge_ms: -20 })).body,
    );
    expect((await analysisOf(artist, created.id)).stale_reasons).toEqual(["offset_changed"]);
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/take/signal", since)).toHaveLength(0);
    expect(callsTo("/v1/analyze/take/align", since)).toHaveLength(0);
    const retimed = deliveryRequest.parse(callsTo("/v1/analyze/take/delivery", since)[0]?.body);
    expect(retimed.offset_ms).toBe(nudged.offset_ms);
    const afterNudge = await analysisOf(artist, created.id);
    expect(afterNudge).toMatchObject({ status: "ready", stale_reasons: [] });
    expect(afterNudge.analysis?.id).not.toBe(first.analysis?.id);
    expect(afterNudge.analysis?.data_file_id).toBe(first.analysis?.data_file_id);
    const dataFile = await artist.browser.get(
      `/files/${String(afterNudge.analysis?.data_file_id)}`,
    );
    expect(dataFile.status).toBe(200);

    await artist.browser.post(`/songs/${song.id}/versions`, {
      name: "Second draft",
      base_revision: 1,
    });
    const versions = versionPage.parse(
      (await artist.browser.get(`/songs/${song.id}/versions`)).body,
    );
    const named = versions.items.find((item) => item.name === "Second draft");
    since = ctx.fakes.audio.calls.length;
    await artist.browser.patch(`/takes/${created.id}`, { lyric_version_id: named?.id });
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/take/signal", since)).toHaveLength(0);
    expect(callsTo("/v1/analyze/take/align", since)).toHaveLength(1);
    expect((await analysisOf(artist, created.id)).stale_reasons).toEqual([]);

    since = ctx.fakes.audio.calls.length;
    await artist.browser.patch(`/takes/${created.id}`, { name: "Keeper" });
    await ctx.core.jobs.runUntilIdle();
    expect(ctx.fakes.audio.calls.length).toBe(since);
  });

  it("runs one more time when the take changes while its analysis runs", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const created = await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    const since = ctx.fakes.audio.calls.length;
    await artist.browser.post(`/takes/${created.id}/analysis`, { stages: "delivery" });
    let nudge: Promise<unknown> | null = null;
    ctx.fakes.audio.respond("/v1/analyze/take/delivery", async (body: unknown) => {
      nudge = artist.browser.patch(`/takes/${created.id}`, { nudge_ms: 15 });
      await nudge;
      return ctx.fakes.audio.request("/v1/analyze/take/delivery", body, z.unknown());
    });
    await ctx.core.jobs.runUntilIdle();
    expect(nudge).not.toBeNull();
    const deliveries = callsTo("/v1/analyze/take/delivery", since).map((call) =>
      deliveryRequest.parse(call.body),
    );
    const current = takeSchema.parse((await artist.browser.get(`/takes/${created.id}`)).body);
    expect(deliveries.at(-1)?.offset_ms).toBe(current.offset_ms);
    expect(await analysisOf(artist, created.id)).toMatchObject({
      status: "ready",
      job: null,
      stale_reasons: [],
    });
  });
});

describe("J-ANA-04 takes without a beat or lyrics, and J-ANA-08 beat-in-take uploads", () => {
  it("estimates the grid from a take with no beat", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithLyrics(artist);
    const created = await uploadTake(artist, song.id, { timingHint: "no_beat" });
    await ctx.core.jobs.runUntilIdle();
    const state = await analysisOf(artist, created.id);
    expect(state.analysis).toMatchObject({
      grid_source: "estimated_from_take",
      bleed: null,
      bleed_skipped_reason: "no_beat",
      take_tempo: { bpm: FAKE_TAKE.bpm },
    });
  });

  it("skips alignment for an ad-lib", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const since = ctx.fakes.audio.calls.length;
    const created = await uploadTake(artist, song.id, { beatId: beat.id, role: "adlib" });
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/take/align", since)).toHaveLength(0);
    const state = await analysisOf(artist, created.id);
    expect(state.analysis?.alignment).toMatchObject({
      method: "onset_fallback",
      failure_reason: "role_adlib",
    });
    expect(state.analysis?.timing_unit).toBe("measures");
  });

  it("moves a beat-in-take upload to where the beat was heard", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const created = await uploadTake(artist, song.id, {
      beatId: beat.id,
      timingHint: "contains_beat",
    });
    await ctx.core.jobs.runUntilIdle();
    const take = takeSchema.parse((await artist.browser.get(`/takes/${created.id}`)).body);
    expect(take.timing.beat_anchor_ms).toBe(FAKE_TAKE.measuredAnchorMs);
    expect((await analysisOf(artist, created.id)).stale_reasons).toEqual([]);
  });
});

describe("J-ANA-05 a beat's new grid re-times its takes", () => {
  it("re-runs delivery for every take on the beat", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const first = await recordedTake(artist, beat.id, song.id);
    await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    const before = await analysisOf(artist, first.id);
    const since = ctx.fakes.audio.calls.length;
    expect((await artist.browser.post(`/beats/${beat.id}/analysis`)).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/beat", since)).toHaveLength(1);
    expect(callsTo("/v1/analyze/take/delivery", since)).toHaveLength(2);
    expect(callsTo("/v1/analyze/take/signal", since)).toHaveLength(0);
    const after = await analysisOf(artist, first.id);
    expect(after.analysis?.id).not.toBe(before.analysis?.id);
    expect(after.stale_reasons).toEqual([]);
  });
});

describe("J-ANA-02 asking for a re-run", () => {
  it("accepts the owner, refuses others and checks the body", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithLyrics(artist);
    const created = await uploadTake(artist, song.id, { timingHint: "no_beat" });
    expectProblem(
      await artist.browser.post(`/takes/${created.id}/analysis`),
      409,
      "take_not_ready",
    );
    await ctx.core.jobs.runUntilIdle();

    const response = await artist.browser.post(`/takes/${created.id}/analysis`, {
      stages: "delivery",
    });
    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ job: { status: "queued" } });
    expectProblem(
      await artist.browser.post(`/takes/${created.id}/analysis`, { stages: "pitch" }),
      400,
      "validation_failed",
    );
    expect((await artist.browser.put(`/takes/${created.id}/analysis`, {})).status).toBe(405);

    const other = await newArtist(ctx);
    expectProblem(await other.browser.get(`/takes/${created.id}/analysis`), 404, "not_found");
    expectProblem(await other.browser.post(`/takes/${created.id}/analysis`), 404, "not_found");
    expectProblem(await artist.browser.get(`/takes/${"0".repeat(24)}/analysis`), 404, "not_found");
    expectProblem(await ctx.agent().get(`/takes/${created.id}/analysis`), 401, "unauthenticated");
  });
});

describe("J-ANA-03 waiting for the beat", () => {
  it("waits for the beat's grid, then times the take against it", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithLyrics(artist);
    const beat = await uploadBeat(artist);
    ctx.fakes.audio.respond("/v1/analyze/beat", new AudioBusyError(BUSY_RETRY_MS));
    const created = await uploadTake(artist, song.id, { beatId: beat.id });
    await ctx.core.jobs.runUntilIdle();
    const waiting = await analysisOf(artist, created.id);
    expect(waiting).toMatchObject({ status: "running", progress: { stage: "waiting_for_beat" } });

    ctx.fakes.clock.advance(BEAT_WAIT_MS);
    const since = ctx.fakes.audio.calls.length;
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/take/signal", since)).toHaveLength(1);
    const ready = await analysisOf(artist, created.id);
    expect(ready).toMatchObject({ status: "ready", stale_reasons: [] });
    expect(ready.analysis?.grid_source).toBe("beat");
  });
});

describe("J-ANA-09 deletion mid-job", () => {
  it("drops a queued analysis when its take is deleted", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithLyrics(artist);
    const created = await uploadTake(artist, song.id, { timingHint: "no_beat" });
    await ctx.core.jobs.runUntilIdle();
    expect((await artist.browser.post(`/takes/${created.id}/analysis`)).status).toBe(202);
    expect((await artist.browser.delete(`/takes/${created.id}`)).status).toBe(204);
    const since = ctx.fakes.audio.calls.length;
    await ctx.core.jobs.runUntilIdle();
    expect(callsTo("/v1/analyze/take/signal", since)).toHaveLength(0);
    expect(
      await ctx.db
        .collection("analyses")
        .countDocuments({ "subject.id": new Types.ObjectId(created.id) }),
    ).toBe(0);
  });
});

describe("J-ANA-06 compare two takes", () => {
  it("compares two analysed takes of a song bar by bar", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const first = await recordedTake(artist, beat.id, song.id);
    const second = await recordedTake(artist, beat.id, song.id);
    const pending = await recordedTake(artist, beat.id, song.id);
    const other = await recordedTake(artist, beat.id, (await songWithLyrics(artist)).id);
    const path = (a: string, b: string) => `/takes/${a}/analysis/comparison?with=${b}`;
    expectProblem(await artist.browser.get(path(first.id, pending.id)), 409, "analysis_not_ready");
    await ctx.core.jobs.runUntilIdle();

    const response = await artist.browser.get(path(first.id, second.id));
    expect(response.status).toBe(200);
    const comparison = takeComparison.parse(response.body);
    expect(comparison).toMatchObject({
      basis: "bars",
      take_id: first.id,
      with_take_id: second.id,
      version_warning: false,
    });
    expect(comparison.units.map((unit) => unit.label)).toEqual(["Bar 1", "Bar 2"]);
    expect(comparison.units[0]?.a).toMatchObject({ bar_class: "in_pocket", unclear_words: 0 });

    expectProblem(await artist.browser.get(path(first.id, other.id)), 400, "different_songs");
    expectProblem(
      await artist.browser.get(`/takes/${first.id}/analysis/comparison`),
      400,
      "validation_failed",
    );
    const stranger = await newArtist(ctx);
    expectProblem(await stranger.browser.get(path(first.id, second.id)), 404, "not_found");
    expectProblem(await ctx.agent().get(path(first.id, second.id)), 401, "unauthenticated");
    expect((await artist.browser.post(path(first.id, second.id))).status).toBe(405);
  });
});

describe("J-ANA-07 AI feedback", () => {
  it("queues feedback once, saves it and shows it for the latest analysis", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const created = await recordedTake(artist, beat.id, song.id);
    const path = `/takes/${created.id}/feedback`;
    expectProblem(await artist.browser.post(path), 409, "analysis_not_ready");
    await ctx.core.jobs.runUntilIdle();
    expect(feedbackState.parse((await artist.browser.get(path)).body)).toMatchObject({
      status: "none",
      feedback: null,
    });

    const first = await artist.browser.post(path);
    expect(first.status).toBe(202);
    const again = await artist.browser.post(path);
    expect(again.body).toEqual(first.body);
    expect(feedbackState.parse((await artist.browser.get(path)).body).status).toBe("queued");
    await ctx.core.jobs.runUntilIdle();

    const ready = feedbackState.parse((await artist.browser.get(path)).body);
    expect(ready).toMatchObject({ status: "ready", job: null, failure: null });
    expect(ready.feedback?.summary.length).toBeGreaterThan(0);
    // The stub names no real bar, so its items are dropped.
    expect(ready.feedback?.items).toEqual([]);
    const call = ctx.fakes.ai.calls.at(-1);
    expect(call?.options.kind).toBe("delivery_feedback");
    expect(JSON.stringify(call?.request.messages)).toContain("Raaste mushkil the");

    const stranger = await newArtist(ctx);
    expectProblem(await stranger.browser.get(path), 404, "not_found");
    expectProblem(await stranger.browser.post(path), 404, "not_found");
    expectProblem(await ctx.agent().get(path), 401, "unauthenticated");
    expect((await artist.browser.put(path, {})).status).toBe(405);
  });

  it("refuses when the AI is off and records a malformed answer as failed", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await createSong(artist, { title: "Broken" });
    await saveDraft(
      artist,
      song.id,
      song.revision,
      draftOf(["[[fail:invalid]] Raaste mushkil the"]),
    );
    const created = await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    const path = `/takes/${created.id}/feedback`;

    ctx.fakes.ai.available = false;
    try {
      expectProblem(await artist.browser.post(path), 503, "ai_unavailable");
    } finally {
      ctx.fakes.ai.available = true;
    }
    expect((await artist.browser.post(path)).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(feedbackState.parse((await artist.browser.get(path)).body)).toMatchObject({
      status: "failed",
      feedback: null,
      failure: { code: "ai_invalid_output" },
    });
  });
});

describe("J-ANA-11 delivery profile for beat matching", () => {
  it("uses the artist's own delivered rate once three aligned main takes exist", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    const takes = analysisModule(ctx.core).takes;
    const flowScore = async () => {
      const list = beatMatchList.parse(
        (await artist.browser.get(`/songs/${song.id}/beat-matches`)).body,
      );
      return list.items[0]?.components.find((component) => component.name === "flow")?.score;
    };
    const first = await recordedTake(artist, beat.id, song.id);
    await recordedTake(artist, beat.id, song.id);
    await uploadTake(artist, song.id, { beatId: beat.id, role: "adlib" });
    await ctx.core.jobs.runUntilIdle();
    expect(await takes.deliveryProfile(artist.id)).toBeNull();
    const before = await flowScore();

    await artist.browser.patch(`/takes/${first.id}`, { nudge_ms: 5 });
    await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    expect(await takes.deliveryProfile(artist.id)).toEqual({
      takes: 3,
      delivered_rate: 4,
      pocket_ms: FAKE_TAKE.pocketMs,
    });
    expect(await flowScore()).toBeGreaterThan(before ?? 0);
  });
});

describe("J-ANA-10 audio service failures on a take", () => {
  it("fails cleanly on a refused file and analyses again when asked", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await songWithLyrics(artist);
    ctx.fakes.audio.respond(
      "/v1/analyze/take/signal",
      new AudioRejectedError("audio_unreadable", 422),
    );
    const created = await recordedTake(artist, beat.id, song.id);
    await ctx.core.jobs.runUntilIdle();
    const failed = await artist.browser.get(`/takes/${created.id}/analysis`);
    expect(failed.status).toBe(200);
    expect(takeAnalysisState.parse(failed.body)).toMatchObject({
      status: "failed",
      analysis: null,
    });
    const take = takeSchema.parse((await artist.browser.get(`/takes/${created.id}`)).body);
    expect(take.analysis_status).toBe("failed");

    expect((await artist.browser.post(`/takes/${created.id}/analysis`)).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect((await analysisOf(artist, created.id)).status).toBe("ready");
  });
});
