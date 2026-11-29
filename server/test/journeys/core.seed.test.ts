import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Seeder } from "../../src/core/seed.js";
import { buildTestApp, type TestApp } from "../support/app.js";

const TEST_ARTIST_SEEDER = "test_artist";
const TEST_SONG_SEEDER = "test_song";
const DEMO_ARTIST = { id: "65f1c0ffee0123456789abcd", email: "demo@barz.local" };

let ctx: TestApp;
let duplicateError: unknown = null;

const artistSeeder: Seeder = () => Promise.resolve({ artist: DEMO_ARTIST });
const songSeeder: Seeder = (seed) =>
  Promise.resolve({ song_id: seed.artist === null ? null : "65f1c0ffee0123456789abce" });

beforeAll(async () => {
  ctx = await buildTestApp({
    hooks: {
      mountRoutes(_router, core) {
        core.addSeeder(TEST_ARTIST_SEEDER, artistSeeder);
        core.addSeeder(TEST_SONG_SEEDER, songSeeder);
        try {
          core.addSeeder(TEST_SONG_SEEDER, songSeeder);
        } catch (error) {
          duplicateError = error;
        }
      },
    },
  });
});

afterAll(async () => {
  await ctx.close();
});

describe("demo seed", () => {
  it("runs module seeders in registration order, each seeing the earlier results", async () => {
    const run = await ctx.seed();
    expect(run.seeders.slice(-2)).toEqual([TEST_ARTIST_SEEDER, TEST_SONG_SEEDER]);
    expect(run.seed).toEqual({
      artist: DEMO_ARTIST,
      song_id: "65f1c0ffee0123456789abce",
      beat_id: null,
      take_id: null,
    });
  });

  it("refuses a second seeder from one module", () => {
    expect(duplicateError).toBeInstanceOf(Error);
  });
});
