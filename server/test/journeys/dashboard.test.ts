import { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dashboardSummary, songPage } from "@barz/shared";
import { registerBeatLibrary, songsModule } from "../../src/modules/songs/index.js";
import { expectProblem, type AuthTestApp } from "./auth.harness.js";
import {
  buildSongsTestApp,
  createSong,
  draftOf,
  newArtist,
  saveDraft,
  songOf,
  type Artist,
} from "./songs.harness.js";

let ctx: AuthTestApp;
let other: Artist;
const readyBeats = new Set<string>();

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  other = await newArtist(ctx);
  registerBeatLibrary(ctx.core, {
    findBeat: (_userId, beatId) =>
      Promise.resolve(readyBeats.has(beatId) ? { status: "ready" } : null),
    getBeatSummaries: () => Promise.resolve(new Map()),
    markBeatUsed: () => Promise.resolve(),
  });
});

afterAll(async () => {
  await ctx.close();
});

const summaryOf = async (artist: Artist) => {
  const response = await artist.browser.get("/dashboard");
  expect(response.status).toBe(200);
  return dashboardSummary.parse(response.body);
};

describe("J-DASH-01 new artist", () => {
  it("answers zeros and empty lists, and 401 when signed out", async () => {
    const artist = await newArtist(ctx);
    expect(await summaryOf(artist)).toEqual({
      counts: { idea: 0, writing: 0, recording: 0, mixing: 0, finished: 0, archived: 0, total: 0 },
      stats: { in_progress: 0, finished: 0, bars_written: 0, takes_recorded: 0, ideas_kept: 0 },
      continue: [],
      activity: [],
    });
    expectProblem(await ctx.agent().get("/dashboard"), 401, "unauthenticated");
  });
});

describe("J-DASH-02 counts by status", () => {
  it("counts unarchived songs per status, archived and total, for this artist only", async () => {
    const artist = await newArtist(ctx);
    for (const status of ["idea", "writing", "writing", "mixing", "finished"] as const) {
      const song = await createSong(artist);
      await artist.browser.patch(`/songs/${song.id}`, { status });
    }
    for (let index = 0; index < 2; index += 1) {
      const song = await createSong(artist);
      await artist.browser.patch(`/songs/${song.id}`, { archived: true });
    }
    await createSong(other);
    const { counts, stats } = await summaryOf(artist);
    expect(counts).toEqual({
      idea: 1,
      writing: 2,
      recording: 0,
      mixing: 1,
      finished: 1,
      archived: 2,
      total: 7,
    });
    expect(stats).toMatchObject({ in_progress: 4, finished: 1 });
  });
});

describe("J-DASH-03 progress steps", () => {
  it("moves through every step and agrees in the list and the detail", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    const step = async () => {
      const detail = songOf(await artist.browser.get(`/songs/${song.id}`));
      const listed = songPage
        .parse((await artist.browser.get("/songs")).body)
        .items.find((s) => s.id === song.id);
      expect(listed?.progress).toBe(detail.progress);
      return { progress: detail.progress, next: detail.next_step };
    };
    expect(await step()).toEqual({ progress: 0, next: "describe_idea" });
    await artist.browser.patch(`/songs/${song.id}`, { brief: { theme: "Roots" } });
    expect(await step()).toEqual({ progress: 10, next: "write_lyrics" });
    await saveDraft(
      artist,
      song.id,
      0,
      draftOf(Array.from({ length: 24 }, (_, i) => `bar ${String(i)}`)),
    );
    expect(await step()).toEqual({ progress: 28, next: "pick_beat" });
    const beatId = new Types.ObjectId().toHexString();
    readyBeats.add(beatId);
    await artist.browser.patch(`/songs/${song.id}`, { beat_id: beatId });
    expect(await step()).toEqual({ progress: 38, next: "record_take" });
    const songs = songsModule(ctx.core);
    await songs.setSongMilestones(artist.id, song.id, { has_main_take: true });
    expect(await step()).toEqual({ progress: 58, next: "mix" });
    await songs.setSongMilestones(artist.id, song.id, { has_mix: true });
    expect(await step()).toEqual({ progress: 68, next: "master" });
    await songs.setSongMilestones(artist.id, song.id, { has_master: true });
    expect(await step()).toEqual({ progress: 83, next: "mark_finished" });
    await songs.setSongMilestones(artist.id, song.id, { has_main_take: false });
    expect((await step()).progress).toBe(63);
    await artist.browser.patch(`/songs/${song.id}`, { status: "finished" });
    expect(await step()).toEqual({ progress: 100, next: null });
  });
});

describe("J-DASH-04 continue", () => {
  it("lists the three most recently worked-on live songs", async () => {
    const artist = await newArtist(ctx);
    const songs = [];
    for (let index = 0; index < 4; index += 1) {
      songs.push(await createSong(artist, { title: `Song ${String(index)}` }));
    }
    const [first, second, , fourth] = songs;
    if (first === undefined || second === undefined || fourth === undefined) {
      throw new Error("Songs were not created.");
    }
    ctx.fakes.clock.advance(60_000);
    await saveDraft(artist, first.id, 0, draftOf(["fresh edit"]));
    await artist.browser.patch(`/songs/${second.id}`, { archived: true });
    await artist.browser.delete(`/songs/${fourth.id}`);
    const summary = await summaryOf(artist);
    expect(summary.continue.map((song) => song.id)[0]).toBe(first.id);
    expect(summary.continue).toHaveLength(2);
    expect(summary.continue.map((song) => song.id)).not.toContain(second.id);
  });
});

describe("J-DASH-05 and 07 activity and quick create", () => {
  it("shows the newest events with titles, drops deleted songs, and puts a new song first", async () => {
    const artist = await newArtist(ctx);
    const kept = await createSong(artist, { title: "Kept song", brief: { theme: "Rain" } });
    await saveDraft(artist, kept.id, 0, draftOf(["a bar"]));
    await artist.browser.post(`/songs/${kept.id}/versions`, {
      name: "Draft one",
      base_revision: 1,
    });
    const gone = await createSong(artist, { title: "Gone song" });
    let summary = await summaryOf(artist);
    expect(summary.activity.map((item) => [item.type, item.song_title])).toEqual(
      expect.arrayContaining([
        ["version", "Kept song"],
        ["status", "Kept song"],
        ["created", "Kept song"],
        ["created", "Gone song"],
      ]),
    );
    const times = summary.activity.map((item) => new Date(item.at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(summary.continue[0]?.id).toBe(gone.id);

    await artist.browser.delete(`/songs/${gone.id}`);
    summary = await summaryOf(artist);
    expect(summary.activity.map((item) => item.song_title)).not.toContain("Gone song");
    expect((await summaryOf(other)).activity.map((item) => item.song_title)).not.toContain(
      "Kept song",
    );
  });
});

describe("J-DASH-06 stats", () => {
  it("counts only non-empty bars as written", async () => {
    const artist = await newArtist(ctx);
    const song = await createSong(artist);
    await saveDraft(artist, song.id, 0, draftOf(["one", "", "two", "  "]));
    expect((await summaryOf(artist)).stats.bars_written).toBe(2);
  });
});
