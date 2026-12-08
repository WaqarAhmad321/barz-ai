import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  REORDERABLE_STAGES,
  USER_PRESETS_MAX,
  mix as mixContract,
  userPreset,
  userPresetList,
  type Mix,
} from "@barz/shared";
import { DELETION_DELAY_MS } from "../../src/modules/auth/deletion.service.js";
import { mixModels } from "../../src/modules/mix/mix.model.js";
import { expectProblem, PASSWORD, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, readyBeat } from "./beats.harness.js";
import { installMixFakes } from "./mix.harness.js";
import { buildSongsTestApp, createSong, newArtist, type Artist } from "./songs.harness.js";
import { uploadTake } from "./takes.harness.js";

let ctx: AuthTestApp;

const HOUR_MS = 60 * 60 * 1000;
const SATURATION_FIRST = [
  "saturation",
  "eq_corrective",
  "compressor",
  "parallel",
  "multiband",
  "eq_tone",
  "de_ess",
  "color",
];

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  installAudioFakes(ctx);
  installMixFakes(ctx);
});

afterEach(async () => {
  await ctx.core.jobs.runUntilIdle();
  ctx.fakes.clock.advance(HOUR_MS);
});

afterAll(async () => {
  await ctx.close();
});

const ifMatch = (mix: Pick<Mix, "revision">) => ({ "If-Match": `"${String(mix.revision)}"` });

async function mixWithOneTrack(artist: Artist) {
  const beat = await readyBeat(ctx, artist);
  const song = await createSong(artist, { title: "Raat" });
  expect((await artist.browser.patch(`/songs/${song.id}`, { beat_id: beat.id })).status).toBe(200);
  await uploadTake(artist, song.id, { beatId: beat.id });
  await ctx.core.jobs.runUntilIdle();
  const created = await artist.browser.post(`/songs/${song.id}/mix`, {});
  expect(created.status).toBe(201);
  const mix = mixContract.parse(created.body);
  const track = mix.tracks[0]?.id ?? "";
  return { song, mix, trackPath: `/songs/${song.id}/mix/tracks/${track}` };
}

function lastTrackPlanRequest(): Record<string, unknown> {
  const call = ctx.fakes.audio.calls.findLast(
    (item) =>
      item.path === "/v1/dsp/plan" &&
      typeof item.body === "object" &&
      item.body !== null &&
      Reflect.get(item.body, "kind") === "track",
  );
  expect(call).toBeDefined();
  return Object.fromEntries(Object.entries(call?.body ?? {}));
}

describe("J-MIX-17 rider, multiband, stage order, slapback and reverb ducking", () => {
  it("starts with the new stages bypassed and today's order, then saves what the artist sets", async () => {
    const artist = await newArtist(ctx);
    const { song, mix, trackPath } = await mixWithOneTrack(artist);
    const first = mix.tracks[0];
    expect(first?.bypass).toMatchObject({ rider: true, multiband: true });
    expect(first?.plan.rider?.bypass).toBe(true);
    expect(first?.stage_order).toEqual([...REORDERABLE_STAGES]);
    expect(mix.buses.reverb.duck_db).toBe(0);
    expect(mix.buses.delay.slap_ms).toBe(100);

    const edited = await artist.browser.patch(
      trackPath,
      {
        bypass: { rider: false, multiband: false },
        overrides: { multiband: { low_hz: 300, ratio: 4 }, rider: { range_db: 8 } },
        stage_order: SATURATION_FIRST,
      },
      ifMatch(mix),
    );
    expect(edited.status).toBe(200);
    const after = mixContract.parse(edited.body);
    expect(after.tracks[0]).toMatchObject({
      bypass: { rider: false, multiband: false },
      overrides: { multiband: { low_hz: 300, ratio: 4 }, rider: { range_db: 8 } },
      stage_order: SATURATION_FIRST,
    });
    expect(lastTrackPlanRequest()).toMatchObject({
      bypass: { rider: false, multiband: false },
      overrides: { multiband: { low_hz: 300, ratio: 4 } },
      stage_order: SATURATION_FIRST,
    });
    const reread = mixContract.parse((await artist.browser.get(`/songs/${song.id}/mix`)).body);
    expect(reread.tracks[0]?.stage_order).toEqual(SATURATION_FIRST);

    const reset = mixContract.parse(
      (await artist.browser.patch(trackPath, { stage_order: null }, ifMatch(after))).body,
    );
    expect(reset.tracks[0]?.stage_order).toEqual([...REORDERABLE_STAGES]);
    expect(lastTrackPlanRequest()).toMatchObject({ stage_order: null });

    const buses = await artist.browser.patch(
      `/songs/${song.id}/mix`,
      { buses: { reverb: { duck_db: 6 }, delay: { note: "slap", slap_ms: 120 } } },
      ifMatch(reset),
    );
    expect(buses.status).toBe(200);
    const slapped = mixContract.parse(buses.body);
    expect(slapped.buses.reverb).toMatchObject({ duck_db: 6 });
    expect(slapped.buses.delay).toMatchObject({ note: "slap", slap_ms: 120 });

    await ctx.core.jobs.runUntilIdle();
    const rendered = await artist.browser.post(`/songs/${song.id}/mix/renders`, { kind: "mix" });
    expect(rendered.status).toBe(202);
    const mixPlan = ctx.fakes.audio.calls.findLast(
      (item) =>
        item.path === "/v1/dsp/plan" &&
        typeof item.body === "object" &&
        item.body !== null &&
        Reflect.get(item.body, "kind") === "mix",
    );
    expect(mixPlan?.body).toMatchObject({
      plan: {
        buses: { reverb: { duck_db: 6 }, delay: { note: "slap", slap_ms: 120 } },
      },
    });
  });

  it.each([
    [{ overrides: { multiband: { low_hz: 50 } } }],
    [{ overrides: { multiband: { high_hz: 12_000 } } }],
    [{ overrides: { multiband: { low_threshold_db: -70 } } }],
    [{ overrides: { rider: { speed_ms: 2000 } } }],
    [{ overrides: { rider: { target_offset_db: 13 } } }],
    [{ stage_order: [...REORDERABLE_STAGES].slice(1) }],
    [{ stage_order: [...REORDERABLE_STAGES.slice(1), "compressor"] }],
    [{ stage_order: [...REORDERABLE_STAGES.slice(1), "gate"] }],
    [{ stage_order: [...REORDERABLE_STAGES, "double"] }],
    [{ bypass: { output: true } }],
  ])("refuses track settings outside the bounds or a bad order: %j", async (patch) => {
    const artist = await newArtist(ctx);
    const { mix, trackPath } = await mixWithOneTrack(artist);
    expectProblem(
      await artist.browser.patch(trackPath, patch, ifMatch(mix)),
      400,
      "validation_failed",
    );
  });

  it.each([
    [{ reverb: { duck_db: 13 } }],
    [{ reverb: { duck_db: -1 } }],
    [{ delay: { slap_ms: 50 } }],
    [{ delay: { slap_ms: 200 } }],
    [{ delay: { note: "1/2" } }],
  ])("refuses bus settings outside the bounds: %j", async (buses) => {
    const artist = await newArtist(ctx);
    const { song, mix } = await mixWithOneTrack(artist);
    expectProblem(
      await artist.browser.patch(`/songs/${song.id}/mix`, { buses }, ifMatch(mix)),
      400,
      "validation_failed",
    );
  });

  it("shows a mix saved before these settings with their defaults", async () => {
    const artist = await newArtist(ctx);
    const { song } = await mixWithOneTrack(artist);
    await mixModels(ctx.core.db).mixes.updateOne(
      { song_id: new Types.ObjectId(song.id) },
      {
        $unset: {
          "buses.reverb.duck_db": "",
          "buses.delay.slap_ms": "",
          "tracks.$[].stage_order": "",
        },
      },
    );
    const old = mixContract.parse((await artist.browser.get(`/songs/${song.id}/mix`)).body);
    expect(old.buses.reverb.duck_db).toBe(0);
    expect(old.buses.delay.slap_ms).toBe(100);
    expect(old.tracks[0]?.stage_order).toEqual([...REORDERABLE_STAGES]);
  });
});

const PRESET_BODY = {
  name: "Raat vocal",
  preset: "drill",
  macros: { presence: 70, punch: 60 },
  overrides: { multiband: { ratio: 5 }, de_ess: { depth_db: 9 } },
  stage_order: SATURATION_FIRST,
};

describe("J-MIX-18 saved presets", () => {
  it("saves, lists, applies and deletes the artist's own presets", async () => {
    const artist = await newArtist(ctx);
    const created = await artist.browser.post("/mix/user-presets", PRESET_BODY);
    expect(created.status).toBe(201);
    const saved = userPreset.parse(created.body);
    expect(created.headers.location).toBe(`/api/v1/mix/user-presets/${saved.id}`);
    expect(saved).toMatchObject(PRESET_BODY);
    const plain = userPreset.parse(
      (await artist.browser.post("/mix/user-presets", { name: " Plain ", preset: null })).body,
    );
    expect(plain).toMatchObject({
      name: "Plain",
      macros: {},
      overrides: {},
      stage_order: [...REORDERABLE_STAGES],
    });

    const listed = userPresetList.parse((await artist.browser.get("/mix/user-presets")).body);
    expect(listed.items.map((item) => item.id)).toEqual([plain.id, saved.id]);

    const { song, mix, trackPath } = await mixWithOneTrack(artist);
    const applied = await artist.browser.post(
      `${trackPath}/apply-preset`,
      { user_preset_id: saved.id },
      ifMatch(mix),
    );
    expect(applied.status).toBe(200);
    const after = mixContract.parse(applied.body);
    expect(after.revision).toBe(mix.revision + 1);
    expect(after.tracks[0]).toMatchObject({
      preset: "drill",
      macros: { presence: 70, punch: 60 },
      overrides: { multiband: { ratio: 5 }, de_ess: { depth_db: 9 } },
      stage_order: SATURATION_FIRST,
    });
    expect(lastTrackPlanRequest()).toMatchObject({
      preset: "drill",
      macros: { presence: 70, punch: 60 },
      stage_order: SATURATION_FIRST,
    });
    const stale = await artist.browser.post(
      `${trackPath}/apply-preset`,
      { user_preset_id: saved.id },
      ifMatch(mix),
    );
    expectProblem(stale, 409, "revision_conflict");
    expectProblem(
      await artist.browser.post(`${trackPath}/apply-preset`, { user_preset_id: saved.id }),
      428,
      "revision_required",
    );
    expectProblem(
      await artist.browser.post(
        `/songs/${song.id}/mix/tracks/${"0".repeat(24)}/apply-preset`,
        { user_preset_id: saved.id },
        ifMatch(after),
      ),
      404,
      "not_found",
    );

    expect((await artist.browser.delete(`/mix/user-presets/${saved.id}`)).status).toBe(204);
    expectProblem(await artist.browser.delete(`/mix/user-presets/${saved.id}`), 404, "not_found");
    expectProblem(
      await artist.browser.post(
        `${trackPath}/apply-preset`,
        { user_preset_id: saved.id },
        ifMatch(after),
      ),
      404,
      "not_found",
    );
    const left = userPresetList.parse((await artist.browser.get("/mix/user-presets")).body);
    expect(left.items.map((item) => item.id)).toEqual([plain.id]);
  });

  it("keeps presets to their owner and refuses anonymous callers", async () => {
    const owner = await newArtist(ctx);
    const saved = userPreset.parse(
      (await owner.browser.post("/mix/user-presets", PRESET_BODY)).body,
    );
    const other = await newArtist(ctx);
    const { mix, trackPath } = await mixWithOneTrack(other);

    const theirs = userPresetList.parse((await other.browser.get("/mix/user-presets")).body);
    expect(theirs.items).toEqual([]);
    expectProblem(await other.browser.delete(`/mix/user-presets/${saved.id}`), 404, "not_found");
    expectProblem(
      await other.browser.post(
        `${trackPath}/apply-preset`,
        { user_preset_id: saved.id },
        ifMatch(mix),
      ),
      404,
      "not_found",
    );

    const anonymous = ctx.agent();
    expectProblem(await anonymous.get("/mix/user-presets"), 401, "unauthenticated");
    expectProblem(await anonymous.post("/mix/user-presets", PRESET_BODY), 401, "unauthenticated");
    expectProblem(await anonymous.delete(`/mix/user-presets/${saved.id}`), 401, "unauthenticated");
    const still = userPresetList.parse((await owner.browser.get("/mix/user-presets")).body);
    expect(still.items.map((item) => item.id)).toEqual([saved.id]);
  });

  it("refuses bad presets, a 51st preset and unknown methods", async () => {
    const artist = await newArtist(ctx);
    for (const body of [
      { ...PRESET_BODY, name: "" },
      { ...PRESET_BODY, name: "x".repeat(41) },
      { ...PRESET_BODY, preset: "polka" },
      { ...PRESET_BODY, macros: { presence: 101 } },
      { ...PRESET_BODY, overrides: { multiband: { ratio: 11 } } },
      { ...PRESET_BODY, stage_order: ["compressor"] },
      { ...PRESET_BODY, surprise: true },
    ]) {
      expectProblem(await artist.browser.post("/mix/user-presets", body), 400, "validation_failed");
    }
    for (let index = 0; index < USER_PRESETS_MAX; index += 1) {
      const response = await artist.browser.post("/mix/user-presets", {
        name: `Preset ${String(index)}`,
        preset: null,
      });
      expect(response.status).toBe(201);
    }
    expectProblem(
      await artist.browser.post("/mix/user-presets", PRESET_BODY),
      409,
      "user_preset_limit",
    );
    expectProblem(
      await artist.browser.put("/mix/user-presets", PRESET_BODY),
      405,
      "method_not_allowed",
    );
    expectProblem(await artist.browser.get("/mix/user-presets/zzz"), 405, "method_not_allowed");
    expectProblem(await artist.browser.delete("/mix/user-presets/not-an-id"), 404, "not_found");
  });
});

describe("J-MIX-18 deleting the account", () => {
  it("deletes the artist's presets with the rest of their data", async () => {
    const artist = await newArtist(ctx);
    expect((await artist.browser.post("/mix/user-presets", PRESET_BODY)).status).toBe(201);
    const { userPresets } = mixModels(ctx.core.db);
    const owner = new Types.ObjectId(artist.id);
    expect(await userPresets.countDocuments({ owner_id: owner })).toBe(1);
    expect((await artist.browser.post("/me/deletion", { password: PASSWORD })).status).toBe(202);
    ctx.fakes.clock.advance(DELETION_DELAY_MS + 1000);
    await ctx.core.jobs.runUntilIdle();
    expect(await userPresets.countDocuments({ owner_id: owner })).toBe(0);
  });
});
