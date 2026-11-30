import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { z } from "zod";
import {
  aiRankedBeatList,
  beatAnalysisState,
  beatMatchList,
  beatPage,
  beatTagList,
  beatUploaded,
  songDetail,
} from "@barz/shared";
import {
  AudioRejectedError,
  AudioUnavailableError,
} from "../../src/core/integrations/audio-service.js";
import { beatsModule } from "../../src/modules/beats/index.js";
import { expectProblem, signUpAndSignIn, type AuthTestApp } from "./auth.harness.js";
import { getBeat, installAudioFakes, readyBeat, uniqueWav, uploadBeat } from "./beats.harness.js";
import { uploadTake } from "./takes.harness.js";
import { buildSongsTestApp, createSong, newArtist, saveDraft } from "./songs.harness.js";

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
});

// Nothing a test queued is left to run inside the next one.
afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
});

afterAll(async () => {
  await ctx.close();
});

const MINUTE_MS = 60_000;

async function runJobsThroughRetries(times: number): Promise<void> {
  for (let attempt = 0; attempt < times; attempt += 1) {
    await ctx.core.jobs.runUntilIdle();
    ctx.fakes.clock.advance(10 * MINUTE_MS);
  }
  await ctx.core.jobs.runUntilIdle();
}

describe("J-BEAT-01 upload and process", () => {
  it("uploads, ingests and analyses a beat, and keeps it private", async () => {
    const artist = await newArtist(ctx);
    const uploaded = await uploadBeat(artist, "Night Drive (prod. Sami).wav");
    expect(uploaded).toMatchObject({
      title: "Night Drive (prod. Sami)",
      status: "processing",
      analysis_status: "pending",
    });
    expect(uploaded.job.status).toBe("queued");
    await ctx.core.jobs.runUntilIdle();

    const beat = await getBeat(artist, uploaded.id);
    expect(beat).toMatchObject({
      status: "ready",
      analysis_status: "ready",
      bpm_detected: 92,
      bpm: 92,
      duration_ms: 95_000,
    });
    expect(beat.files.processing_id).not.toBeNull();
    expect(beat.files.sync_id).toBe(beat.files.processing_id);
    expect(beat.key).toEqual({ pitch_class: 9, mode: "minor" });
    expect(beat.usage).toEqual({ songs: 0, takes: 0, mixes: 0 });

    const analysis = beatAnalysisState.parse(
      (await artist.browser.get(`/beats/${beat.id}/analysis`)).body,
    );
    expect(analysis.status).toBe("ready");
    expect(analysis.analysis?.tempo.bpm).toBe(92);

    const other = await newArtist(ctx);
    expectProblem(await other.browser.get(`/beats/${beat.id}`), 404, "not_found");
    expectProblem(await other.browser.get(`/beats/${beat.id}/analysis`), 404, "not_found");
    expect(beatPage.parse((await other.browser.get("/beats")).body).items).toEqual([]);
    expectProblem(await ctx.agent().get("/beats"), 401, "unauthenticated");
    const unverified = await signUpAndSignIn(ctx, `unverified-${beat.id}@example.com`);
    expectProblem(
      await unverified.postFile("/beats", uniqueWav(), "a.wav", "audio/wav"),
      403,
      "email_not_verified",
    );
  });
});

describe("J-BEAT-02 upload rejections", () => {
  it("refuses a missing file, a non-audio file and a duplicate", async () => {
    const artist = await newArtist(ctx);
    expectProblem(
      await artist.browser.postForm("/beats", { title: "No file" }),
      400,
      "upload_missing",
    );
    const text = Buffer.from("just some words, not audio at all, sorry");
    expectProblem(
      await artist.browser.postFile("/beats", text, "song.mp3", "audio/mpeg"),
      415,
      "unsupported_audio_format",
    );
    const bytes = uniqueWav();
    const first = await artist.browser.postFile("/beats", bytes, "a.wav", "audio/wav");
    expect(first.status).toBe(201);
    const again = await artist.browser.postFile("/beats", bytes, "b.wav", "audio/wav");
    expectProblem(again, 409, "duplicate_beat");
    expect(again.body).toMatchObject({ existing_beat_id: beatUploaded.parse(first.body).id });
  });
});

describe("J-BEAT-03 failed ingest and retry", () => {
  it("fails permanently on unreadable audio, and retries a transient failure", async () => {
    const artist = await newArtist(ctx);
    ctx.fakes.audio.respond("/v1/ingest/audio", new AudioRejectedError("audio_unreadable", 422));
    const broken = await uploadBeat(artist);
    await ctx.core.jobs.runUntilIdle();
    expect(await getBeat(artist, broken.id)).toMatchObject({
      status: "failed",
      failure_code: "audio_unreadable",
    });
    expectProblem(
      await artist.browser.post(`/beats/${broken.id}/processing`),
      409,
      "not_retryable",
    );

    ctx.fakes.audio.respond(
      "/v1/ingest/audio",
      new AudioUnavailableError(),
      new AudioUnavailableError(),
      new AudioUnavailableError(),
    );
    const flaky = await uploadBeat(artist);
    await runJobsThroughRetries(3);
    expect(await getBeat(artist, flaky.id)).toMatchObject({
      status: "failed",
      failure_code: "ingest_failed",
    });
    const retry = await artist.browser.post(`/beats/${flaky.id}/processing`);
    expect(retry.status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    expect(await getBeat(artist, flaky.id)).toMatchObject({
      status: "ready",
      analysis_status: "ready",
    });
  });
});

describe("J-BEAT-04 confirm the BPM and fix the one", () => {
  it("refuses grid edits before analysis, then re-grids on each change", async () => {
    const artist = await newArtist(ctx);
    const pending = await uploadBeat(artist);
    expectProblem(
      await artist.browser.patch(`/beats/${pending.id}`, { bpm_confirmed: 140 }),
      409,
      "beat_not_ready",
    );

    const beat = await readyBeat(ctx, artist, 70);
    const confirmed = await artist.browser.patch(`/beats/${beat.id}`, { bpm_confirmed: 140 });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toMatchObject({
      bpm_confirmed: 140,
      bpm: 140,
      grid_revision: beat.grid_revision + 1,
    });
    await ctx.core.jobs.runUntilIdle();
    const hinted = ctx.fakes.audio.calls.filter((call) => call.path === "/v1/analyze/beat").at(-1);
    expect(hinted?.body).toMatchObject({ hints: { bpm: 140 } });
    const shifted = await artist.browser.patch(`/beats/${beat.id}`, { downbeat_shift: 2 });
    expect(shifted.body).toMatchObject({
      downbeat_shift: 2,
      grid_revision: beat.grid_revision + 2,
    });
    await ctx.core.jobs.runUntilIdle();
    const cleared = await artist.browser.patch(`/beats/${beat.id}`, { bpm_confirmed: null });
    expect(cleared.body).toMatchObject({ bpm_confirmed: null, bpm: 70 });
    await ctx.core.jobs.runUntilIdle();
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { bpm_confirmed: 39 }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { bpm_confirmed: 241 }),
      400,
      "validation_failed",
    );
    const keyed = await artist.browser.patch(`/beats/${beat.id}`, {
      key_confirmed: { pitch_class: 2, mode: "major" },
    });
    expect(keyed.body).toMatchObject({ key: { pitch_class: 2, mode: "major" } });
    const other = await newArtist(ctx);
    expectProblem(
      await other.browser.patch(`/beats/${beat.id}`, { title: "Mine" }),
      404,
      "not_found",
    );
  });
});

describe("J-BEAT-05 details and tags", () => {
  it("edits details and normalises tags within the limits", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const patched = await artist.browser.patch(`/beats/${beat.id}`, {
      title: "Raat Ka Safar",
      producer: "Sami",
      moods: ["dark", "chill"],
      genres: ["desi_hip_hop"],
      custom_tags: ["  Late   Night ", "late night", "Lo-Fi"],
    });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({
      title: "Raat Ka Safar",
      producer: "Sami",
      custom_tags: ["late night", "lo-fi"],
    });
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { moods: ["sleepy"] }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { title: "" }),
      400,
      "validation_failed",
    );
    const eleven = Array.from({ length: 11 }, (_, index) => `tag ${String(index)}`);
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { custom_tags: eleven }),
      400,
      "validation_failed",
    );
    expect(beatTagList.parse((await artist.browser.get("/beats/tags")).body).items).toEqual([
      { tag: "late night", count: 1 },
      { tag: "lo-fi", count: 1 },
    ]);

    const now = new Date();
    await ctx.db.collection("beats").insertMany(
      Array.from({ length: 20 }, (_, beatIndex) => ({
        owner_id: new Types.ObjectId(artist.id),
        title: `filler ${String(beatIndex)}`,
        status: "ready",
        files: { original_id: new Types.ObjectId() },
        content_sha256: String(beatIndex).padStart(64, "0"),
        custom_tags: Array.from({ length: 10 }, (_, tag) => `t${String(beatIndex)}-${String(tag)}`),
        archived_at: null,
        created_at: now,
        updated_at: now,
      })),
    );
    expectProblem(
      await artist.browser.patch(`/beats/${beat.id}`, { custom_tags: ["brand new"] }),
      400,
      "custom_tag_limit",
    );
  });
});

describe("J-BEAT-06 list, filter and sort", () => {
  it("filters by BPM, key, tag and text, sorts both ways and pages without gaps", async () => {
    const artist = await newArtist(ctx);
    const slow = await readyBeat(ctx, artist, 70);
    const mid = await readyBeat(ctx, artist, 95);
    const fast = await readyBeat(ctx, artist, 140);
    await artist.browser.patch(`/beats/${slow.id}`, { title: "Slow Jam", custom_tags: ["lo-fi"] });
    await artist.browser.patch(`/beats/${fast.id}`, {
      key_confirmed: { pitch_class: 2, mode: "major" },
    });
    const ids = async (query: string) =>
      beatPage
        .parse((await artist.browser.get(`/beats?${query}`)).body)
        .items.map((item) => item.id);

    expect(await ids("bpm_min=90&bpm_max=100")).toEqual([mid.id]);
    expect(new Set(await ids("bpm_min=135&bpm_max=145&include_half_double=true"))).toEqual(
      new Set([slow.id, fast.id]),
    );
    expect(await ids("key=2&mode=major")).toEqual([fast.id]);
    expect(await ids("tags=lo-fi")).toEqual([slow.id]);
    expect(await ids("q=slow")).toEqual([slow.id]);
    expect(await ids("sort=bpm&order=asc")).toEqual([slow.id, mid.id, fast.id]);
    expect(await ids("sort=bpm&order=desc")).toEqual([fast.id, mid.id, slow.id]);

    const first = beatPage.parse(
      (await artist.browser.get("/beats?sort=bpm&order=asc&limit=2")).body,
    );
    const second = beatPage.parse(
      (
        await artist.browser.get(
          `/beats?sort=bpm&order=asc&limit=2&cursor=${first.next_cursor ?? ""}`,
        )
      ).body,
    );
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual([
      slow.id,
      mid.id,
      fast.id,
    ]);
    expect(second.next_cursor).toBeNull();

    await artist.browser.patch(`/beats/${mid.id}`, { archived: true });
    expect(await ids("")).not.toContain(mid.id);
    expect(await ids("archived=true")).toEqual([mid.id]);
    expectProblem(await artist.browser.get("/beats?sort=loudness"), 400, "validation_failed");
  });
});

describe("J-BEAT-07 matching", () => {
  it("ranks beats for a song by the rules, then by the AI", async () => {
    const artist = await newArtist(ctx);
    const steady = await readyBeat(ctx, artist, 92);
    const halfTime = await readyBeat(ctx, artist, 180);
    const far = await readyBeat(ctx, artist, 60);
    await artist.browser.patch(`/beats/${steady.id}`, { moods: ["aggressive"] });
    const song = await createSong(artist, {
      title: "Jeet Pe",
      brief: { moods: ["aggressive"], bpm_min: 88, bpm_max: 96 },
    });
    const empty = await artist.browser.get(`/songs/${song.id}/beat-matches`);
    const flowOfEmpty = beatMatchList
      .parse(empty.body)
      .items[0]?.components.find((part) => part.name === "flow");
    expect(flowOfEmpty?.score).toBe(50);

    await saveDraft(artist, song.id, song.revision, {
      sections: [
        {
          id: "verse-001",
          type: "verse",
          label: "",
          bars: [
            { id: "verse-bar-1", text: "Raaste mushkil the, par maine seekha street pe" },
            { id: "verse-bar-2", text: "Haar ke baad hi milti hai khushi jeet pe" },
          ],
        },
      ],
    });
    const response = await artist.browser.get(`/songs/${song.id}/beat-matches?limit=3`);
    expect(response.status).toBe(200);
    const items = beatMatchList.parse(response.body).items;
    expect(items.map((item) => item.beat.id)[0]).toBe(steady.id);
    expect(items.at(-1)?.beat.id).toBe(far.id);
    const half = items.find((item) => item.beat.id === halfTime.id);
    expect(half?.components.find((part) => part.name === "tempo")?.score).toBe(100);

    const ranked = await artist.browser.post(`/songs/${song.id}/beat-matches/ai-rank`);
    expect(ranked.status).toBe(200);
    expect(aiRankedBeatList.parse(ranked.body).items).toHaveLength(3);
    const other = await newArtist(ctx);
    expectProblem(await other.browser.get(`/songs/${song.id}/beat-matches`), 404, "not_found");

    const failing = await createSong(artist, { title: "[[fail:overload]]" });
    expectProblem(
      await artist.browser.post(`/songs/${failing.id}/beat-matches/ai-rank`),
      503,
      "ai_unavailable",
    );
    const lonely = await newArtist(ctx);
    const lonelySong = await createSong(lonely, { title: "Alone" });
    expectProblem(
      await lonely.browser.post(`/songs/${lonelySong.id}/beat-matches/ai-rank`),
      409,
      "no_candidates",
    );
  });
});

describe("J-BEAT-08 archive and delete", () => {
  it("protects beats with takes, unlinks songs, and deletes idempotently", async () => {
    const artist = await newArtist(ctx);
    const used = await readyBeat(ctx, artist);
    const recorded = await createSong(artist, { title: "Recorded on it" });
    await uploadTake(artist, recorded.id, { beatId: used.id });
    const blocked = await artist.browser.delete(`/beats/${used.id}`);
    expectProblem(blocked, 409, "beat_in_use");
    expect(blocked.body).toMatchObject({ usage: { takes: 1 } });
    expect((await getBeat(artist, used.id)).status).toBe("ready");

    const linked = await readyBeat(ctx, artist);
    const song = await createSong(artist, { title: "Uses a beat" });
    const set = await artist.browser.patch(`/songs/${song.id}`, { beat_id: linked.id });
    expect(set.status).toBe(200);
    expect((await getBeat(artist, linked.id)).usage.songs).toBe(1);
    const other = await newArtist(ctx);
    expect((await other.browser.delete(`/beats/${linked.id}`)).status).toBe(204);
    expect((await getBeat(artist, linked.id)).status).toBe("ready");
    expect((await artist.browser.delete(`/beats/${linked.id}`)).status).toBe(204);
    expect(songDetail.parse((await artist.browser.get(`/songs/${song.id}`)).body).beat).toBeNull();
    expectProblem(await artist.browser.get(`/beats/${linked.id}`), 404, "not_found");
    expect((await artist.browser.delete(`/beats/${linked.id}`)).status).toBe(204);
    expect(
      await ctx.db
        .collection("analyses")
        .countDocuments({ "subject.id": new Types.ObjectId(linked.id) }),
    ).toBe(0);
  });
});

describe("J-BEAT-09 account deletion", () => {
  it("removes every beat, file and analysis even when in use", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const song = await createSong(artist, { title: "Has a take" });
    await uploadTake(artist, song.id, { beatId: beat.id });
    await beatsModule(ctx.core).beats.deleteAllForUser(artist.id);
    const owner = new Types.ObjectId(artist.id);
    expect(await ctx.db.collection("beats").countDocuments({ owner_id: owner })).toBe(0);
    expect(await ctx.db.collection("analyses").countDocuments({ owner_id: owner })).toBe(0);
    expect(await ctx.db.collection("files").countDocuments({ owner_id: owner, kind: "beat" })).toBe(
      0,
    );
  });
});

describe("J-BEAT-10 re-analysis asked for mid-run", () => {
  it("runs once more instead of joining the running job", async () => {
    const artist = await newArtist(ctx);
    const beat = await readyBeat(ctx, artist);
    const since = ctx.fakes.audio.calls.length;
    await artist.browser.post(`/beats/${beat.id}/analysis`);
    ctx.fakes.audio.respond("/v1/analyze/beat", async (body: unknown) => {
      await artist.browser.post(`/beats/${beat.id}/analysis`);
      return ctx.fakes.audio.request("/v1/analyze/beat", body, z.unknown());
    });
    await ctx.core.jobs.runUntilIdle();
    const calls = ctx.fakes.audio.calls
      .slice(since)
      .filter((call) => call.path === "/v1/analyze/beat");
    expect(calls).toHaveLength(3);
    const state = await artist.browser.get(`/beats/${beat.id}/analysis`);
    expect(state.body).toMatchObject({ status: "ready", job: null });
  });
});
