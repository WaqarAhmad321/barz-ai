import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Seeder } from "../../src/core/seed.js";
import { buildTestApp, type TestApp } from "../support/app.js";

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
        core.addSeeder("auth", artistSeeder);
        core.addSeeder("songs", songSeeder);
        try {
          core.addSeeder("songs", songSeeder);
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
    expect(await ctx.seed()).toEqual({
      seeders: ["auth", "songs"],
      seed: {
        artist: DEMO_ARTIST,
        song_id: "65f1c0ffee0123456789abce",
        beat_id: null,
        take_id: null,
      },
    });
  });

  it("refuses a second seeder from one module", () => {
    expect(duplicateError).toBeInstanceOf(Error);
  });
});
