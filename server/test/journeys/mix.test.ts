import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { mix as mixContract, mixPresets, type Mix } from "@barz/shared";
import { expectProblem, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, readyBeat } from "./beats.harness.js";
import { installMixFakes } from "./mix.harness.js";
import { buildSongsTestApp, createSong, newArtist, type Artist } from "./songs.harness.js";
import { uploadTake } from "./takes.harness.js";

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
  installMixFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
});

afterAll(async () => {
  await ctx.close();
});

const ifMatch = (mix: Pick<Mix, "revision">) => ({ "If-Match": `"${String(mix.revision)}"` });

async function songWithBeat(artist: Artist) {
  const beat = await readyBeat(ctx, artist);
  const song = await createSong(artist, { title: "Raat" });
  const linked = await artist.browser.patch(`/songs/${song.id}`, { beat_id: beat.id });
  expect(linked.status).toBe(200);
  return { song, beat };
}

async function createMix(artist: Artist, songId: string, body: object = {}): Promise<Mix> {
  const response = await artist.browser.post(`/songs/${songId}/mix`, body);
  expect(response.status).toBe(201);
  return mixContract.parse(response.body);
}

async function getMix(artist: Artist, songId: string): Promise<Mix> {
  const response = await artist.browser.get(`/songs/${songId}/mix`);
  expect(response.status).toBe(200);
  return mixContract.parse(response.body);
}

describe("J-MIX-01 create the mix", () => {
  it("takes the newest take of each role with automatic settings", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    await uploadTake(artist, song.id, { beatId: beat.id });
    const main = await uploadTake(artist, song.id, { beatId: beat.id });
    const double = await uploadTake(artist, song.id, { beatId: beat.id, role: "double" });
    const adlib = await uploadTake(artist, song.id, { beatId: beat.id, role: "adlib" });
    await ctx.core.jobs.runUntilIdle();

    expectProblem(await artist.browser.get(`/songs/${song.id}/mix`), 404, "not_found");
    const response = await artist.browser.post(`/songs/${song.id}/mix`, {});
    expect(response.status).toBe(201);
    expect(response.headers.location).toBe(`/api/v1/songs/${song.id}/mix`);
    const mix = mixContract.parse(response.body);
    expect(mix).toMatchObject({ revision: 0, style: "clean", beat_id: beat.id });
    expect(mix.tracks.map((track) => [track.take_id, track.role])).toEqual([
      [main.id, "main"],
      [double.id, "double"],
      [adlib.id, "adlib"],
    ]);
    const first = mix.tracks[0];
    expect(first).toMatchObject({ preset: null, take_missing: false, auto: { status: "ready" } });
    expect(first?.auto.actions.length).toBeGreaterThan(0);
    expect(first?.macros.presence).toBe(50);
    expect(Object.keys(first?.plan ?? {})).toContain("de_ess");
    expect(mix.tracks[2]?.pan).not.toBe(0);
    expect(mix.master).toMatchObject({ target: "streaming", lufs: -14, ceiling_dbtp: -1 });

    expectProblem(await artist.browser.post(`/songs/${song.id}/mix`, {}), 409, "mix_exists");
    const stranger = await newArtist(ctx);
    expectProblem(await stranger.browser.get(`/songs/${song.id}/mix`), 404, "not_found");
    expectProblem(await stranger.browser.post(`/songs/${song.id}/mix`, {}), 404, "not_found");
    expectProblem(await ctx.agent().get(`/api/v1/songs/${song.id}/mix`), 401, "unauthenticated");
  });

  it("uses exactly the takes asked for, and refuses an empty song or a foreign take", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const a = await uploadTake(artist, song.id, { beatId: beat.id });
    const b = await uploadTake(artist, song.id, { beatId: beat.id });
    const elsewhere = await createSong(artist, { title: "Other" });
    const foreign = await uploadTake(artist, elsewhere.id);
    await ctx.core.jobs.runUntilIdle();

    expectProblem(
      await artist.browser.post(`/songs/${song.id}/mix`, { take_ids: [foreign.id] }),
      409,
      "take_not_in_song",
    );
    const mix = await createMix(artist, song.id, { take_ids: [b.id, a.id] });
    expect(mix.tracks.map((track) => track.take_id)).toEqual([b.id, a.id]);

    const empty = await createSong(artist, { title: "Empty" });
    expectProblem(await artist.browser.post(`/songs/${empty.id}/mix`, {}), 409, "nothing_to_mix");
    expectProblem(
      await artist.browser.post(`/songs/${empty.id}/mix`, { take_ids: [] }),
      400,
      "validation_failed",
    );
  });
});

describe("J-MIX-02 presets", () => {
  it("lists styles, track presets, macros, targets and bounds", async () => {
    const artist = await newArtist(ctx);
    const response = await artist.browser.get("/mix/presets");
    expect(response.status).toBe(200);
    const presets = mixPresets.parse(response.body);
    expect(presets.presets.map((preset) => preset.id)).toEqual(
      expect.arrayContaining([
        "clean",
        "trap",
        "drill",
        "boom_bap",
        "lofi",
        "phone_radio",
        "adlib_hype",
      ]),
    );
    expect(presets.macros).toHaveLength(8);
    expect(presets.targets.map((target) => target.id)).toContain("custom");
    expect(presets.chain_bounds.de_ess?.depth_db).toEqual({ min: 0, max: 14, unit: "dB" });
    expectProblem(await ctx.agent().get("/api/v1/mix/presets"), 401, "unauthenticated");
  });
});

describe("J-MIX-03 edit a track and the mix", () => {
  it("changes settings at the revision read, and refuses stale or missing revisions", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    await uploadTake(artist, song.id, { beatId: beat.id });
    await ctx.core.jobs.runUntilIdle();
    const mix = await createMix(artist, song.id);
    const track = mix.tracks[0]?.id ?? "";
    const path = `/songs/${song.id}/mix/tracks/${track}`;

    const edited = await artist.browser.patch(
      path,
      { macros: { presence: 70 }, gain_trim_db: 1.5, overrides: { de_ess: { depth_db: 8 } } },
      ifMatch(mix),
    );
    expect(edited.status).toBe(200);
    const after = mixContract.parse(edited.body);
    expect(after.revision).toBe(1);
    expect(after.tracks[0]).toMatchObject({
      gain_trim_db: 1.5,
      macros: { presence: 70 },
      overrides: { de_ess: { depth_db: 8 } },
    });

    const cleared = mixContract.parse(
      (await artist.browser.patch(path, { overrides: { de_ess: null } }, ifMatch(after))).body,
    );
    expect(cleared.tracks[0]?.overrides).toEqual({});

    const stale = await artist.browser.patch(path, { mute: true }, ifMatch(mix));
    expectProblem(stale, 409, "revision_conflict");
    expect(stale.body).toMatchObject({ current: 2 });
    expectProblem(await artist.browser.patch(path, { mute: true }), 428, "revision_required");
    expectProblem(
      await artist.browser.patch(path, { macros: { presence: 150 } }, ifMatch(cleared)),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.browser.patch(
        `/songs/${song.id}/mix/tracks/${"0".repeat(24)}`,
        { mute: true },
        ifMatch(cleared),
      ),
      404,
      "not_found",
    );

    const styled = mixContract.parse(
      (
        await artist.browser.patch(
          `/songs/${song.id}/mix`,
          { style: "lofi", master: { target: "loud" }, beat: { duck: { depth_db: 5 } } },
          ifMatch(cleared),
        )
      ).body,
    );
    expect(styled).toMatchObject({
      style: "lofi",
      master: { target: "loud", lufs: -11, ceiling_dbtp: -2 },
      beat: { duck: { mode: "presence", depth_db: 5 } },
      buses: { reverb: { type: "hall" } },
    });
    expect(styled.tracks[0]?.plan).not.toEqual(cleared.tracks[0]?.plan === undefined);
  });
});

describe("J-MIX-04 add and remove tracks", () => {
  it("adds a take once, refuses others' takes and removes idempotently", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const first = await uploadTake(artist, song.id, { beatId: beat.id });
    const second = await uploadTake(artist, song.id, { beatId: beat.id, role: "adlib" });
    await ctx.core.jobs.runUntilIdle();
    const mix = await createMix(artist, song.id, { take_ids: [first.id] });

    const added = await artist.browser.post(
      `/songs/${song.id}/mix/tracks`,
      { take_id: second.id },
      ifMatch(mix),
    );
    expect(added.status).toBe(201);
    const withTwo = mixContract.parse(added.body);
    const track = withTwo.tracks.find((item) => item.take_id === second.id);
    expect(added.headers.location).toBe(`/api/v1/songs/${song.id}/mix/tracks/${track?.id ?? ""}`);
    expect(track).toMatchObject({ role: "adlib" });

    expectProblem(
      await artist.browser.post(
        `/songs/${song.id}/mix/tracks`,
        { take_id: second.id },
        ifMatch(withTwo),
      ),
      409,
      "track_exists",
    );
    const stranger = await newArtist(ctx);
    const strangerSong = await createSong(stranger);
    const foreign = await uploadTake(stranger, strangerSong.id);
    expectProblem(
      await artist.browser.post(
        `/songs/${song.id}/mix/tracks`,
        { take_id: foreign.id },
        ifMatch(withTwo),
      ),
      404,
      "not_found",
    );

    const remove = () =>
      artist.browser.delete(`/songs/${song.id}/mix/tracks/${track?.id ?? ""}`, ifMatch(withTwo));
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(204);
    expect((await getMix(artist, song.id)).tracks.map((item) => item.take_id)).toEqual([first.id]);
  });

  it("holds at most 24 tracks", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const takes = [];
    for (let index = 0; index < 25; index += 1) {
      // Each upload queues processing, and a person may have 10 jobs waiting at once.
      if (index % 8 === 7) await ctx.core.jobs.runUntilIdle();
      takes.push(await uploadTake(artist, song.id, { beatId: beat.id }));
    }
    await ctx.core.jobs.runUntilIdle();
    const full = await createMix(artist, song.id, {
      take_ids: takes.slice(0, 24).map((take) => take.id),
    });
    expectProblem(
      await artist.browser.post(
        `/songs/${song.id}/mix/tracks`,
        { take_id: takes[24]?.id },
        ifMatch(full),
      ),
      409,
      "track_limit",
    );
  });
});

describe("J-MIX-05 re-run the auto engineer", () => {
  it("waits for analysis, then applies it and starts macros and overrides over", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const take = await uploadTake(artist, song.id, { beatId: beat.id });
    const mix = await createMix(artist, song.id, { take_ids: [take.id] });
    const track = mix.tracks[0]?.id ?? "";
    expect(mix.tracks[0]?.auto).toMatchObject({ status: "waiting", actions: [] });
    const auto = `/songs/${song.id}/mix/tracks/${track}/auto`;
    expectProblem(await artist.browser.post(auto, {}, ifMatch(mix)), 409, "analysis_not_ready");

    await ctx.core.jobs.runUntilIdle();
    const tweaked = mixContract.parse(
      (
        await artist.browser.patch(
          `/songs/${song.id}/mix/tracks/${track}`,
          { macros: { air: 80 } },
          ifMatch(mix),
        )
      ).body,
    );
    expect(tweaked.tracks[0]?.auto.status).toBe("waiting");
    const rerun = await artist.browser.post(auto, {}, ifMatch(tweaked));
    expect(rerun.status).toBe(200);
    const after = mixContract.parse(rerun.body);
    expect(after.tracks[0]?.auto.status).toBe("ready");
    expect(after.tracks[0]?.auto.actions.length).toBeGreaterThan(0);
    expect(after.tracks[0]?.macros.air).toBe(50);
  });
});
