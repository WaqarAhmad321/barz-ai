import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  dashboardSummary,
  historyPage,
  mix as mixContract,
  mixPresets,
  renderPage,
  render as renderContract,
  renderQueued,
  songDetail,
  type Mix,
  type Render,
} from "@barz/shared";
import {
  AudioRejectedError,
  AudioUnavailableError,
} from "../../src/core/integrations/audio-service.js";
import { mixModule } from "../../src/modules/mix/index.js";
import { buildAuthTestApp, expectProblem, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, readyBeat } from "./beats.harness.js";
import { installMixFakes } from "./mix.harness.js";
import { buildSongsTestApp, createSong, newArtist, type Artist } from "./songs.harness.js";
import { uploadTake } from "./takes.harness.js";

let ctx: AuthTestApp;

const HOUR_MS = 60 * 60 * 1000;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
  installMixFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
  // Sign-ups are limited per hour, and this file signs up more artists than that.
  ctx.fakes.clock.advance(HOUR_MS);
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

  it("opens with the starred ready take of a role, then the newest ready one", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const starred = await uploadTake(artist, song.id, { beatId: beat.id });
    await uploadTake(artist, song.id, { beatId: beat.id });
    const readyDouble = await uploadTake(artist, song.id, { beatId: beat.id, role: "double" });
    await ctx.core.jobs.runUntilIdle();
    expect((await artist.browser.patch(`/takes/${starred.id}`, { is_best: true })).status).toBe(
      200,
    );
    ctx.fakes.audio.respond("/v1/ingest/audio", new AudioRejectedError("audio_unreadable", 422));
    const failed = await uploadTake(artist, song.id, { beatId: beat.id, role: "double" });
    await ctx.core.jobs.runUntilIdle();
    expect((await artist.browser.get(`/takes/${failed.id}`)).body).toMatchObject({
      status: "failed",
    });

    const mix = await createMix(artist, song.id);
    expect(mix.tracks.map((track) => track.take_id)).toEqual([starred.id, readyDouble.id]);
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

  it("swaps a track to another take of its role and keeps the strip's settings", async () => {
    const artist = await newArtist(ctx);
    const { song, beat } = await songWithBeat(artist);
    const first = await uploadTake(artist, song.id, { beatId: beat.id });
    const better = await uploadTake(artist, song.id, { beatId: beat.id });
    const adlib = await uploadTake(artist, song.id, { beatId: beat.id, role: "adlib" });
    await ctx.core.jobs.runUntilIdle();
    const mix = await createMix(artist, song.id, { take_ids: [first.id] });
    const trackId = mix.tracks[0]?.id ?? "";
    const path = `/songs/${song.id}/mix/tracks/${trackId}`;
    const edited = mixContract.parse(
      (
        await artist.browser.patch(
          path,
          {
            preset: "trap",
            macros: { presence: 70 },
            gain_trim_db: -3,
            nudge_ms: 25,
            clip: { start_ms: 100, end_ms: 900 },
          },
          ifMatch(mix),
        )
      ).body,
    );
    expect(edited.tracks[0]).toMatchObject({ nudge_ms: 25, gain_trim_db: -3 });

    const swapped = await artist.browser.patch(path, { take_id: better.id }, ifMatch(edited));
    expect(swapped.status).toBe(200);
    const after = mixContract.parse(swapped.body);
    expect(after.tracks).toHaveLength(1);
    expect(after.tracks[0]).toMatchObject({
      id: trackId,
      take_id: better.id,
      preset: "trap",
      macros: { presence: 70 },
      gain_trim_db: -3,
      nudge_ms: 0,
      clip: null,
      auto: { status: "ready" },
    });
    expect(await getMix(artist, song.id)).toEqual(after);
    expect((await requestRender(artist, song.id, { kind: "mix" })).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();

    const current = await getMix(artist, song.id);
    expectProblem(
      await artist.browser.patch(path, { take_id: adlib.id }, ifMatch(current)),
      400,
      "validation_failed",
    );
    const withFirst = mixContract.parse(
      (
        await artist.browser.post(
          `/songs/${song.id}/mix/tracks`,
          { take_id: first.id },
          ifMatch(current),
        )
      ).body,
    );
    expectProblem(
      await artist.browser.patch(path, { take_id: first.id }, ifMatch(withFirst)),
      409,
      "track_exists",
    );
    const elsewhere = await createSong(artist, { title: "Other" });
    const otherSong = await uploadTake(artist, elsewhere.id);
    expectProblem(
      await artist.browser.patch(path, { take_id: otherSong.id }, ifMatch(withFirst)),
      409,
      "take_not_in_song",
    );
    const stranger = await newArtist(ctx);
    const foreign = await uploadTake(stranger, (await createSong(stranger)).id);
    expectProblem(
      await artist.browser.patch(path, { take_id: foreign.id }, ifMatch(withFirst)),
      404,
      "not_found",
    );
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

async function readyMix(artist: Artist, roles: ("main" | "double" | "adlib")[] = ["main"]) {
  const { song, beat } = await songWithBeat(artist);
  for (const role of roles) {
    await uploadTake(artist, song.id, { beatId: beat.id, role });
  }
  await ctx.core.jobs.runUntilIdle();
  const mix = await createMix(artist, song.id);
  await ctx.core.jobs.runUntilIdle();
  return { song, beat, mix };
}

async function requestRender(artist: Artist, songId: string, body: object) {
  return artist.browser.post(`/songs/${songId}/mix/renders`, body);
}

async function renderOf(artist: Artist, id: string): Promise<Render> {
  const response = await artist.browser.get(`/renders/${id}`);
  expect(response.status).toBe(200);
  return renderContract.parse(response.body);
}

const RANGE = { start_ms: 0, end_ms: 10_000 };
// The reverb send in the fake's track plan (fixtures/dsp/plan-auto.json).
const INHERITED_REVERB_DB = -24;

describe("J-MIX-06 stem preview", () => {
  it("queues a stem, answers the same request from cache once ready, and downloads it", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const track = mix.tracks[0]?.id ?? "";
    const first = await requestRender(artist, song.id, {
      kind: "stem",
      track_id: track,
      range: RANGE,
    });
    expect(first.status).toBe(202);
    const queued = renderQueued.parse(first.body);
    expect(first.headers.location).toBe(`/api/v1/renders/${queued.render.id}`);
    expect(queued.render).toMatchObject({ kind: "stem", status: "queued", range: RANGE });
    await ctx.core.jobs.runUntilIdle();
    const ready = await renderOf(artist, queued.render.id);
    expect(ready).toMatchObject({ status: "ready", progress: 100, sample_rate: 48_000 });
    expect(ready.files.audio).not.toBeNull();
    expect(ready.input_measurements?.noise_floor_dbfs).not.toBeUndefined();

    const again = await requestRender(artist, song.id, {
      kind: "stem",
      track_id: track,
      range: RANGE,
    });
    expect(again.status).toBe(200);
    expect(renderContract.parse(again.body).id).toBe(ready.id);

    expectProblem(
      await requestRender(artist, song.id, {
        kind: "stem",
        track_id: track,
        range: { start_ms: 0, end_ms: 3000 },
      }),
      400,
      "invalid_range",
    );
    expectProblem(
      await requestRender(artist, song.id, { kind: "stem", range: RANGE }),
      400,
      "validation_failed",
    );

    // Creating the mix started every full stem, so this is already a cache hit.
    const fullResponse = await requestRender(artist, song.id, { kind: "stem", track_id: track });
    expect(fullResponse.status).toBe(200);
    const full = { render: renderContract.parse(fullResponse.body) };
    const pending = renderQueued.parse(
      (
        await requestRender(artist, song.id, {
          kind: "stem",
          track_id: track,
          range: { start_ms: 2000, end_ms: 9000 },
        })
      ).body,
    );
    expectProblem(
      await artist.browser.get(`/renders/${pending.render.id}/download`),
      409,
      "render_not_ready",
    );
    await ctx.core.jobs.runUntilIdle();
    const download = await artist.browser.get(`/renders/${full.render.id}/download`);
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain("stem).flac");

    const stranger = await newArtist(ctx);
    expectProblem(await stranger.browser.get(`/renders/${ready.id}`), 404, "not_found");
    expectProblem(
      await stranger.browser.post(`/songs/${song.id}/mix/renders`, { kind: "mix" }),
      404,
      "not_found",
    );
  });
});

describe("J-MIX-07 before and after", () => {
  it("renders processed and bypass previews of the same range", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const solo = [mix.tracks[0]?.id ?? ""];
    const after = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "mix", range: RANGE, solo })).body,
    );
    const before = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "mix", range: RANGE, solo, variant: "bypass" }))
        .body,
    );
    expect(before.render.id).not.toBe(after.render.id);
    await ctx.core.jobs.runUntilIdle();
    for (const id of [after.render.id, before.render.id]) {
      const ready = await renderOf(artist, id);
      expect(ready.status).toBe("ready");
      expect(ready.measurements?.integrated_lufs).not.toBeNull();
      expect(ready.files).toMatchObject({ listen: null });
    }
  });
});

describe("J-MIX-08 full mix, master and export", () => {
  it("renders the stems and the mix, masters it, and exports WAV and MP3", async () => {
    const artist = await newArtist(ctx);
    const { song } = await readyMix(artist, ["main", "double"]);
    const full = renderQueued.parse((await requestRender(artist, song.id, { kind: "mix" })).body);
    await ctx.core.jobs.runUntilIdle();
    const mixed = await renderOf(artist, full.render.id);
    expect(mixed).toMatchObject({
      status: "ready",
      stems_total: 2,
      stems_done: 2,
      format: "wav_f32",
    });
    expect(mixed.files.listen).not.toBeNull();
    const songAfterMix = songDetail.parse((await artist.browser.get(`/songs/${song.id}`)).body);
    expect(songAfterMix.milestones).toMatchObject({ has_mix: true, has_master: false });
    const withGains = await getMix(artist, song.id);
    expect(withGains.tracks[0]?.auto_gain_db).toBe(2.19);

    const wav = renderQueued.parse((await requestRender(artist, song.id, { kind: "master" })).body);
    await ctx.core.jobs.runUntilIdle();
    const mastered = await renderOf(artist, wav.render.id);
    expect(mastered).toMatchObject({
      status: "ready",
      target: "streaming",
      format: "wav24",
      master_result: { target_lufs: -14, target_reached: true },
      settings_changed: false,
    });
    const download = await artist.browser.get(`/renders/${mastered.id}/download`);
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain('filename="Raat (Master).wav"');
    expect(
      (
        await artist.browser.getWithHeaders(`/renders/${mastered.id}/download`, {
          Range: "bytes=0-3",
        })
      ).status,
    ).toBe(206);

    const mp3 = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "master", format: "mp3_320" })).body,
    );
    await ctx.core.jobs.runUntilIdle();
    const exported = await renderOf(artist, mp3.render.id);
    expect(exported).toMatchObject({ status: "ready", format: "mp3_320" });
    expect(exported.files.listen).not.toBeNull();
    expect(
      (await artist.browser.get(`/renders/${exported.id}/download`)).headers["content-disposition"],
    ).toContain("(Master).mp3");
    expect(
      songDetail.parse((await artist.browser.get(`/songs/${song.id}`)).body).milestones,
    ).toMatchObject({
      has_mix: true,
      has_master: true,
    });

    await artist.browser.patch(
      `/songs/${song.id}/mix`,
      { master: { glue: 60 } },
      ifMatch(withGains),
    );
    expect((await renderOf(artist, mastered.id)).settings_changed).toBe(true);
  });
});

describe("J-MIX-08 mastering again", () => {
  it("keeps a master current when only measured gains or an equal setting changed", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    // Mastered straight away: the mix under it renders in the same job and stores its gains.
    const queued = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "master" })).body,
    );
    await ctx.core.jobs.runUntilIdle();
    const measured = await getMix(artist, song.id);
    expect(measured.tracks[0]?.auto_gain_db).toBe(2.19);
    expect((await renderOf(artist, queued.render.id)).settings_changed).toBe(false);

    const retarget = async (target: string) => {
      const response = await artist.browser.patch(
        `/songs/${song.id}/mix`,
        { master: { target } },
        ifMatch(await getMix(artist, song.id)),
      );
      expect(response.status).toBe(200);
    };
    await retarget("loud");
    expect((await requestRender(artist, song.id, { kind: "master" })).status).toBe(202);
    await ctx.core.jobs.runUntilIdle();
    await retarget("streaming");

    // Setting the send to the value it already inherits sounds the same, so the earlier render is
    // the answer, and it counts as current again.
    const patched = await artist.browser.patch(
      `/songs/${song.id}/mix/tracks/${mix.tracks[0]?.id ?? ""}`,
      { sends: { reverb_db: INHERITED_REVERB_DB } },
      ifMatch(await getMix(artist, song.id)),
    );
    expect(patched.status).toBe(200);
    expect((await renderOf(artist, queued.render.id)).settings_changed).toBe(true);
    const again = await requestRender(artist, song.id, { kind: "master" });
    expect(again.status).toBe(200);
    expect(renderContract.parse(again.body)).toMatchObject({
      id: queued.render.id,
      target: "streaming",
      settings_changed: false,
    });
  });
});

describe("J-MIX-09 audio service down", () => {
  it("retries, fails with render_failed, and queues the same render again on request", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const track = mix.tracks[0]?.id ?? "";
    const unavailable = () => new AudioUnavailableError();
    ctx.fakes.audio.respond("/v1/dsp/chain", unavailable, unavailable, unavailable);
    const body = { kind: "stem", track_id: track, range: RANGE };
    const queued = renderQueued.parse((await requestRender(artist, song.id, body)).body);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await ctx.core.jobs.runUntilIdle();
      ctx.fakes.clock.advance(10 * 60 * 1000);
    }
    await ctx.core.jobs.runUntilIdle();
    const failed = await renderOf(artist, queued.render.id);
    expect(failed).toMatchObject({ status: "failed", error: { code: "render_failed" } });

    const retried = await requestRender(artist, song.id, body);
    expect(retried.status).toBe(202);
    expect(renderQueued.parse(retried.body).render.id).toBe(queued.render.id);
    await ctx.core.jobs.runUntilIdle();
    expect((await renderOf(artist, queued.render.id)).status).toBe("ready");
  });
});

describe("J-MIX-11 supersede and plan snapshots", () => {
  it("replaces a queued preview with a newer one and renders the plan it was hashed from", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const older = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "mix", range: RANGE })).body,
    );
    const track = mix.tracks[0]?.id ?? "";
    const edited = mixContract.parse(
      (
        await artist.browser.patch(
          `/songs/${song.id}/mix/tracks/${track}`,
          { gain_trim_db: -3 },
          ifMatch(mix),
        )
      ).body,
    );
    const newer = renderQueued.parse(
      (
        await requestRender(artist, song.id, {
          kind: "mix",
          range: { start_ms: 2000, end_ms: 12_000 },
        })
      ).body,
    );
    expect((await renderOf(artist, older.render.id)).status).toBe("superseded");
    const callsBefore = ctx.fakes.audio.calls.length;
    await ctx.core.jobs.runUntilIdle();
    const mixCalls = ctx.fakes.audio.calls
      .slice(callsBefore)
      .filter((call) => call.path === "/v1/dsp/mix");
    expect(mixCalls).toHaveLength(1);
    expect(JSON.stringify(mixCalls[0]?.body)).toContain('"gain_trim_db":-3');
    expect((await renderOf(artist, newer.render.id)).status).toBe("ready");
    expect(edited.revision).toBe(1);
  });
});

describe("J-MIX-10 render rate limit", () => {
  it("answers the 31st render request in a minute with 429 and its headers", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const body = { kind: "stem", track_id: mix.tracks[0]?.id };
    for (let index = 0; index < 30; index += 1) {
      expect((await requestRender(artist, song.id, body)).status).toBe(200);
    }
    const limited = await requestRender(artist, song.id, body);
    expectProblem(limited, 429, "rate_limited");
    expect(limited.headers["retry-after"]).toBeDefined();
    ctx.fakes.clock.advance(61_000);
  });
});

async function masterOf(artist: Artist, songId: string): Promise<Render> {
  const queued = renderQueued.parse((await requestRender(artist, songId, { kind: "master" })).body);
  await ctx.core.jobs.runUntilIdle();
  return renderOf(artist, queued.render.id);
}

describe("J-MIX-12 history, keep, restore and deletion", () => {
  it("lists masters, keeps one, restores its settings and deletes renders idempotently", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist);
    const first = await masterOf(artist, song.id);
    const changed = mixContract.parse(
      (
        await artist.browser.patch(
          `/songs/${song.id}/mix`,
          { style: "drill", master: { target: "club" } },
          ifMatch(mix),
        )
      ).body,
    );
    const second = await masterOf(artist, song.id);
    expect(second.target).toBe("club");

    const list = renderPage.parse(
      (await artist.browser.get(`/songs/${song.id}/mix/renders?kind=master&limit=1`)).body,
    );
    expect(list.items.map((item) => item.id)).toEqual([second.id]);
    expect(list.next_cursor).not.toBeNull();
    const next = renderPage.parse(
      (
        await artist.browser.get(
          `/songs/${song.id}/mix/renders?kind=master&limit=1&cursor=${encodeURIComponent(list.next_cursor ?? "")}`,
        )
      ).body,
    );
    expect(next.items.map((item) => item.id)).toEqual([first.id]);

    const kept = await artist.browser.patch(`/renders/${first.id}`, { keep: true });
    expect(renderContract.parse(kept.body).keep).toBe(true);
    expect((await renderOf(artist, first.id)).settings_changed).toBe(true);

    const restored = await artist.browser.post(
      `/songs/${song.id}/mix/restore`,
      { render_id: first.id },
      ifMatch(changed),
    );
    expect(restored.status).toBe(200);
    expect(mixContract.parse(restored.body)).toMatchObject({
      revision: changed.revision + 1,
      style: "clean",
      master: { target: "streaming" },
    });
    expectProblem(
      await artist.browser.post(`/songs/${song.id}/mix/restore`, { render_id: first.id }),
      428,
      "revision_required",
    );

    const events = historyPage.parse(
      (await artist.browser.get(`/songs/${song.id}/history?limit=50`)).body,
    );
    expect(
      events.items.filter((event) => event.type === "render").map((event) => event.id),
    ).toEqual(expect.arrayContaining([first.id, second.id]));

    expect((await artist.browser.delete(`/renders/${second.id}`)).status).toBe(204);
    expect((await artist.browser.delete(`/renders/${second.id}`)).status).toBe(204);
    expectProblem(await artist.browser.get(`/renders/${second.id}`), 404, "not_found");

    expect((await artist.browser.delete(`/songs/${song.id}`)).status).toBe(204);
    await ctx.core.jobs.runUntilIdle();
    const owner = new Types.ObjectId(artist.id);
    expect(
      await ctx.db
        .collection("renders")
        .countDocuments({ owner_id: owner, song_id: new Types.ObjectId(song.id) }),
    ).toBe(0);
    expect(await ctx.db.collection("mixes").countDocuments({ owner_id: owner })).toBe(0);
    expect(
      await ctx.db.collection("files").countDocuments({ owner_id: owner, kind: "render" }),
    ).toBe(0);
  });
});

describe("J-MIX-13 take deleted", () => {
  it("drops the take's track and stems, and refuses a stale restore", async () => {
    const artist = await newArtist(ctx);
    const { song, mix } = await readyMix(artist, ["main", "double"]);
    const master = await masterOf(artist, song.id);
    const double = mix.tracks.find((track) => track.role === "double");
    const removed = mixContract.parse(
      (
        await artist.browser.delete(
          `/songs/${song.id}/mix/tracks/${double?.id ?? ""}`,
          ifMatch(mix),
        )
      ).status === 204
        ? (await artist.browser.get(`/songs/${song.id}/mix`)).body
        : {},
    );
    expect((await artist.browser.delete(`/takes/${double?.take_id ?? ""}`)).status).toBe(204);
    await ctx.core.jobs.runUntilIdle();
    expect(
      await ctx.db
        .collection("renders")
        .countDocuments({ take_id: new Types.ObjectId(double?.take_id ?? "") }),
    ).toBe(0);
    const stale = await artist.browser.post(
      `/songs/${song.id}/mix/restore`,
      { render_id: master.id },
      ifMatch(removed),
    );
    expectProblem(stale, 409, "take_missing");
    expect(stale.body).toMatchObject({ take_missing_track_ids: [double?.id] });
  });
});

describe("J-MIX-15 quota full", () => {
  it("evicts previews first, then refuses with 413 and queues nothing", async () => {
    const small = await buildAuthTestApp({ STORAGE_QUOTA_BYTES: String(10 * 1024 * 1024) });
    try {
      installAudioFakes(small);
      installMixFakes(small);
      const artist = await newArtist(small);
      const beat = await readyBeat(small, artist);
      const song = await createSong(artist, { title: "Big" });
      await artist.browser.patch(`/songs/${song.id}`, { beat_id: beat.id });
      await uploadTake(artist, song.id, { beatId: beat.id });
      await small.core.jobs.runUntilIdle();
      expect((await artist.browser.post(`/songs/${song.id}/mix`, {})).status).toBe(201);
      await small.core.jobs.runUntilIdle();
      const jobsBefore = await small.db.collection("jobs").countDocuments({ type: "render_mix" });
      const refused = await artist.browser.post(`/songs/${song.id}/mix/renders`, { kind: "mix" });
      expectProblem(refused, 413, "quota_exceeded");
      expect(await small.db.collection("jobs").countDocuments({ type: "render_mix" })).toBe(
        jobsBefore,
      );
    } finally {
      await small.close();
    }
  });
});

describe("J-MIX-16 service functions", () => {
  it("pages history without gaps and counts only the owner's mixes", async () => {
    const artist = await newArtist(ctx);
    const { song, beat, mix } = await readyMix(artist);
    for (let index = 0; index < 3; index += 1) {
      const response = await requestRender(artist, song.id, {
        kind: "master",
        format: index % 2 === 0 ? "wav24" : "mp3_320",
      });
      expect(response.status).toBe(202);
      await ctx.core.jobs.runUntilIdle();
      await artist.browser.patch(
        `/songs/${song.id}/mix`,
        { master: { glue: 40 + index } },
        ifMatch(await getMix(artist, song.id)),
      );
    }
    const { renders } = mixModule(ctx.core);
    const all = await renders.history(artist.id, song.id, { before: null, limit: 50 });
    const seen: string[] = [];
    let before: { at: Date; id: string } | null = null;
    for (;;) {
      const page = await renders.history(artist.id, song.id, { before, limit: 2 });
      if (page.length === 0) break;
      seen.push(...page.map((event) => event.id));
      const last = page.at(-1);
      before = last === undefined ? null : { at: new Date(last.at), id: last.id };
    }
    expect(seen).toEqual(all.map((event) => event.id));
    expect(new Set(seen).size).toBe(seen.length);

    const recent = await renders.recent(artist.id, 20);
    expect(recent.every((event) => event.song_id === song.id)).toBe(true);
    expect(
      await mixModule(ctx.core).mixes.countMixesUsingTake(artist.id, mix.tracks[0]?.take_id ?? ""),
    ).toBe(1);
    expect(await renders.countMixesUsingBeat(artist.id, beat.id)).toBe(1);
    const stranger = await newArtist(ctx);
    expect(await renders.countMixesUsingBeat(stranger.id, beat.id)).toBe(0);
    expect(
      await mixModule(ctx.core).mixes.countMixesUsingTake(
        stranger.id,
        mix.tracks[0]?.take_id ?? "",
      ),
    ).toBe(0);
    expectProblem(await artist.browser.delete(`/beats/${beat.id}`), 409, "beat_in_use");

    const summary = dashboardSummary.parse((await artist.browser.get("/dashboard")).body);
    expect(summary.activity.some((item) => item.type === "render")).toBe(true);
  });
});

describe("J-MIX-12 retention sweep", () => {
  it("deletes previews unused for a day and keeps the master", async () => {
    const artist = await newArtist(ctx);
    const { song } = await readyMix(artist);
    const preview = renderQueued.parse(
      (await requestRender(artist, song.id, { kind: "mix", range: RANGE })).body,
    );
    const master = await masterOf(artist, song.id);
    ctx.fakes.clock.advance(25 * 60 * 60 * 1000);
    await mixModule(ctx.core).renders.sweep();
    expectProblem(await artist.browser.get(`/renders/${preview.render.id}`), 404, "not_found");
    expect((await renderOf(artist, master.id)).status).toBe("ready");
  });
});

describe("J-MIX-14 engineer feedback", () => {
  it("follows a full mix, drops suggestions for unknown controls, and keeps the facts without AI", async () => {
    const artist = await newArtist(ctx);
    const { song } = await readyMix(artist);
    expectProblem(
      await artist.browser.post(`/songs/${song.id}/mix/feedback`),
      409,
      "no_full_render",
    );

    const full = renderQueued.parse((await requestRender(artist, song.id, { kind: "mix" })).body);
    await ctx.core.jobs.runUntilIdle();
    const after = await getMix(artist, song.id);
    expect(after.feedback).toMatchObject({
      status: "ready",
      render_id: full.render.id,
      ai_notes: "ok",
    });
    const codes = after.feedback.items.map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining(["denoise", "de_ess"]));
    const denoise = after.feedback.items.find((item) => item.code === "denoise");
    expect(denoise).toMatchObject({ group: "done" });
    expect(denoise?.before).not.toBeNull();
    // The stub AI names no real control, so its suggestions are dropped before storing.
    expect(after.feedback.items.filter((item) => item.group === "suggestion")).toEqual([]);
    const aiCall = ctx.fakes.ai.calls.at(-1);
    expect(aiCall?.options.kind).toBe("mix_advice");

    ctx.fakes.ai.available = false;
    try {
      const asked = await artist.browser.post(`/songs/${song.id}/mix/feedback`);
      expect(asked.status).toBe(202);
      await ctx.core.jobs.runUntilIdle();
    } finally {
      ctx.fakes.ai.available = true;
    }
    const offline = await getMix(artist, song.id);
    expect(offline.feedback).toMatchObject({ status: "ready", ai_notes: "unavailable" });
    expect(offline.feedback.items.length).toBeGreaterThan(0);

    // Six requests an hour per song, the refused and offline ones above included.
    for (let index = 0; index < 4; index += 1) {
      expect((await artist.browser.post(`/songs/${song.id}/mix/feedback`)).status).toBe(202);
    }
    expectProblem(await artist.browser.post(`/songs/${song.id}/mix/feedback`), 429, "rate_limited");
  });
});
