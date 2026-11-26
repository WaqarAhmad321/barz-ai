import { access } from "node:fs/promises";
import { join } from "node:path";
import { Types } from "mongoose";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createProfileService } from "../../src/modules/profile/profile.service.js";
import { pdfBytes } from "../support/fixtures.js";
import {
  accountOf,
  errorsOf,
  profileOf,
  buildAuthTestApp,
  expectProblem,
  PASSWORD,
  signUpAndSignIn,
  verifiedArtist,
  type AuthTestApp,
  type Browser,
} from "./auth.harness.js";

const MIB = 1024 * 1024;
let ctx: AuthTestApp;

beforeEach(async () => {
  ctx = await buildAuthTestApp();
});

afterEach(async () => {
  await ctx.close();
});

const DEFAULTS = {
  artist_name: null,
  bio: "",
  genres: [],
  custom_genres: [],
  languages: [],
  custom_languages: [],
  avatar_url: null,
  updated_at: null,
};

function jpegWithGps(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#ff3ad4" } })
    .jpeg()
    .withExif({
      IFD0: { Copyright: "secret" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "24/1 51/1 0/1" },
    })
    .toBuffer();
}

function png(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#3ad4ff" } })
    .png()
    .toBuffer();
}

async function fileExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

async function storedPath(ctx: AuthTestApp, avatarUrl: string): Promise<string> {
  const id = avatarUrl.split("/").at(-1) ?? "";
  const record = await ctx.db.collection("files").findOne({ _id: new Types.ObjectId(id) });
  return join(ctx.storageDir, String(record?.storage_key));
}

function apiPath(url: string): string {
  return url.replace("/api/v1", "");
}

async function fetchFile(browser: Browser, url: string) {
  return browser
    .raw(apiPath(url))
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        done(null, Buffer.concat(chunks));
      });
    });
}

describe("J-PROF-01 onboarding", () => {
  it("starts empty, saves the wizard in one patch, and completes onboarding", async () => {
    const artist = await verifiedArtist(ctx, "onboard@example.com");
    expect((await artist.get("/me/profile")).body).toEqual(DEFAULTS);
    expect(await ctx.db.collection("profiles").countDocuments()).toBe(0);
    expect(accountOf(await artist.get("/me")).profile).toEqual({
      artist_name: null,
      avatar_url: null,
      onboarding_completed: false,
    });

    const saved = await artist.patch("/me/profile", {
      artist_name: "  Talha   Anjum ",
      languages: ["roman_urdu", "english", "punjabi"],
      genres: ["desi_hip_hop", "drill"],
      custom_genres: ["  qawwali   trap "],
      bio: "Karachi.\r\nBars daily.",
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      artist_name: "Talha Anjum",
      languages: ["roman_urdu", "english", "punjabi"],
      genres: ["desi_hip_hop", "drill"],
      custom_genres: ["qawwali trap"],
      bio: "Karachi.\nBars daily.",
    });
    expect((await artist.get("/me/profile")).body).toEqual(saved.body);
    expect(accountOf(await artist.get("/me")).profile).toEqual({
      artist_name: "Talha Anjum",
      avatar_url: null,
      onboarding_completed: true,
    });
    expect(
      errorsOf(await artist.patch("/me/profile", { artist_name: null })).artist_name,
    ).toBeDefined();
    expectProblem(
      await artist.patch("/me/profile", { artist_name: "   " }),
      400,
      "validation_failed",
    );

    const unverified = await signUpAndSignIn(ctx, "pending@example.com");
    expectProblem(await unverified.get("/me/profile"), 403, "email_not_verified");
    expectProblem(await unverified.patch("/me/profile", { bio: "x" }), 403, "email_not_verified");
    expectProblem(await ctx.agent().get("/me/profile"), 401, "unauthenticated");
    expectProblem(await ctx.agent().patch("/me/profile", { bio: "x" }), 401, "unauthenticated");
  });
});

describe("J-PROF-02 validation and merge patch", () => {
  it("checks every field and patches only what is sent", async () => {
    const artist = await verifiedArtist(ctx, "rules@example.com");
    const unknownGenre = await artist.patch("/me/profile", { genres: ["polka"] });
    expectProblem(unknownGenre, 400, "validation_failed");
    expect(errorsOf(unknownGenre)["genres.0"]).toBeDefined();
    expectProblem(
      await artist.patch("/me/profile", { genres: ["drill", "drill"] }),
      400,
      "validation_failed",
    );
    const nine = [
      "desi_hip_hop",
      "boom_bap",
      "trap",
      "drill",
      "old_school",
      "conscious",
      "lofi",
      "rnb",
      "grime",
    ];
    expectProblem(await artist.patch("/me/profile", { genres: nine }), 400, "validation_failed");
    const overTotal = await artist.patch("/me/profile", {
      genres: nine.slice(0, 6),
      custom_genres: ["Qawwali", "Ghazal", "Baila"],
    });
    expect(errorsOf(overTotal).genres).toBeDefined();
    expectProblem(
      await artist.patch("/me/profile", { custom_genres: ["x".repeat(31)] }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.patch("/me/profile", { custom_genres: ["<script>"] }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.patch("/me/profile", { custom_languages: ["Pashto", "Sindhi", "Saraiki"] }),
      400,
      "validation_failed",
    );

    const mapped = await artist.patch("/me/profile", {
      artist_name: "Faris",
      genres: ["trap"],
      custom_genres: ["Boom-Bap", "Qawwali", "qawwali"],
      custom_languages: ["Roman Urdu", "Urdu script"],
    });
    expect(mapped.body).toMatchObject({
      genres: ["trap", "boom_bap"],
      custom_genres: ["Qawwali"],
      languages: ["roman_urdu", "urdu"],
      custom_languages: [],
    });
    const custom = await artist.patch("/me/profile", { custom_languages: ["Pashto"] });
    expect(custom.body).toMatchObject({
      languages: ["roman_urdu", "urdu"],
      custom_languages: ["Pashto"],
    });
    expectProblem(
      await artist.patch("/me/profile", { artist_name: "Evil‮eman" }),
      400,
      "validation_failed",
    );
    expectProblem(await artist.patch("/me/profile", { bio: "a​b" }), 400, "validation_failed");
    expectProblem(
      await artist.patch("/me/profile", { bio: "line\n".repeat(13) + "end" }),
      400,
      "validation_failed",
    );
    expectProblem(
      await artist.patch("/me/profile", { bio: "x".repeat(501) }),
      400,
      "validation_failed",
    );
    expect((await artist.patch("/me/profile", { artist_name: "می‌خواهم" })).status).toBe(200);
    expect(profileOf(await artist.patch("/me/profile", { bio: "first" })).bio).toBe("first");
    const cleared = await artist.patch("/me/profile", { bio: null });
    expect(cleared.body).toMatchObject({
      bio: "",
      genres: ["trap", "boom_bap"],
      artist_name: "می‌خواهم",
    });
    expect(profileOf(await artist.patch("/me/profile", { genres: null })).genres).toEqual([]);
    const unknownField = await artist.patch("/me/profile", { avatar_url: "/x" });
    expectProblem(unknownField, 400, "validation_failed");
    const wrongType = await artist.put("/me/profile", { bio: "x" });
    expectProblem(wrongType, 405, "method_not_allowed");
  });
});

describe("J-PROF-03 picture", () => {
  it("stores a clean square WebP, replaces and removes it, and refuses bad files", async () => {
    const artist = await verifiedArtist(ctx, "picture@example.com");
    const first = await artist.upload(
      "/me/avatar",
      await jpegWithGps(1024, 768),
      "phone.jpg",
      "image/jpeg",
    );
    expect(first.status).toBe(200);
    expect(profileOf(first).avatar_url).toMatch(/^\/api\/v1\/files\/[0-9a-f]{24}$/);
    expect(profileOf(first).artist_name).toBeNull();
    expect(accountOf(await artist.get("/me")).profile.onboarding_completed).toBe(false);
    const served = await fetchFile(artist, profileOf(first).avatar_url ?? "");
    expect(served.headers["content-type"]).toBe("image/webp");
    const meta = await sharp(z.instanceof(Buffer).parse(served.body)).metadata();
    expect({
      format: meta.format,
      width: meta.width,
      height: meta.height,
      exif: meta.exif,
      xmp: meta.xmp,
    }).toEqual({
      format: "webp",
      width: 512,
      height: 512,
      exif: undefined,
      xmp: undefined,
    });

    const oldPath = await storedPath(ctx, profileOf(first).avatar_url ?? "");
    const second = await artist.upload("/me/avatar", await png(300, 200), "new.png", "image/png");
    expect(profileOf(second).avatar_url).not.toBe(profileOf(first).avatar_url);
    expectProblem(await artist.get(apiPath(profileOf(first).avatar_url ?? "")), 404, "not_found");
    expect(await fileExists(oldPath)).toBe(false);

    expectProblem(
      await artist.upload("/me/avatar", pdfBytes(), "fake.png", "image/png"),
      415,
      "unsupported_image_format",
    );
    const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    expectProblem(
      await artist.upload("/me/avatar", gif, "a.gif", "image/gif"),
      415,
      "unsupported_image_format",
    );
    const huge = Buffer.concat([await png(200, 200), Buffer.alloc(6 * MIB)]);
    expectProblem(
      await artist.upload("/me/avatar", huge, "big.png", "image/png"),
      413,
      "file_too_large",
    );
    expectProblem(
      await artist.upload("/me/avatar", await png(64, 64), "tiny.png", "image/png"),
      400,
      "image_too_small",
    );
    const jpeg = await jpegWithGps(600, 600);
    expectProblem(
      await artist.upload(
        "/me/avatar",
        jpeg.subarray(0, Math.floor(jpeg.length / 2)),
        "cut.jpg",
        "image/jpeg",
      ),
      400,
      "image_unreadable",
    );
    const giant = await sharp({
      create: { width: 6000, height: 6000, channels: 3, background: "#000000" },
    })
      .png()
      .toBuffer();
    expect(giant.length).toBeLessThan(5 * MIB);
    expectProblem(
      await artist.upload("/me/avatar", giant, "giant.png", "image/png"),
      400,
      "image_unreadable",
    );
    expectProblem(
      await artist.upload("/me/avatar", await png(200, 200), "a.png", "image/png", "picture"),
      400,
      "upload_missing",
    );
    expectProblem(await artist.put("/me/avatar"), 415, "unsupported_media_type");

    const secondPath = await storedPath(ctx, profileOf(second).avatar_url ?? "");
    expect((await artist.delete("/me/avatar")).status).toBe(204);
    expect(profileOf(await artist.get("/me/profile")).avatar_url).toBeNull();
    expect(await fileExists(secondPath)).toBe(false);
    expect((await artist.delete("/me/avatar")).status).toBe(204);

    for (let upload = 10; upload < 20; upload += 1) {
      await artist.upload("/me/avatar", await png(130, 130), "again.png", "image/png");
    }
    expectProblem(
      await artist.upload("/me/avatar", await png(130, 130), "again.png", "image/png"),
      429,
      "rate_limited",
    );

    const unverified = await signUpAndSignIn(ctx, "nopic@example.com");
    expectProblem(
      await unverified.upload("/me/avatar", await png(200, 200), "a.png", "image/png"),
      403,
      "email_not_verified",
    );
    expectProblem(await ctx.agent().delete("/me/avatar"), 401, "unauthenticated");
  });
});

describe("J-PROF-04 isolation", () => {
  it("keeps each artist's profile and picture private", async () => {
    const a = await verifiedArtist(ctx, "a@example.com", ctx.agent("203.0.113.70"));
    const b = await verifiedArtist(ctx, "b@example.com", ctx.agent("203.0.113.71"));
    await a.patch("/me/profile", { artist_name: "A", genres: ["drill"] });
    const aPicture =
      profileOf(await a.upload("/me/avatar", await png(200, 200), "a.png", "image/png"))
        .avatar_url ?? "";
    const aBefore = (await a.get("/me/profile")).body;
    await b.patch("/me/profile", { artist_name: "B", genres: ["trap"] });
    await b.upload("/me/avatar", await png(200, 200), "b.png", "image/png");
    expect((await b.get("/me/profile")).body).toMatchObject({ artist_name: "B", genres: ["trap"] });
    expectProblem(await b.get(apiPath(aPicture)), 404, "not_found");
    expect((await a.get("/me/profile")).body).toEqual(aBefore);
  });
});

describe("J-PROF-05 read for the co-writer", () => {
  it("returns defaults, then saved values, then defaults after account deletion", async () => {
    const profiles = createProfileService(ctx.core);
    const artist = await verifiedArtist(ctx, "cowriter@example.com");
    const id = accountOf(await artist.get("/me")).id;
    expect(await profiles.getProfile(id)).toEqual(DEFAULTS);
    await artist.patch("/me/profile", {
      artist_name: "Hasan",
      languages: ["english"],
      custom_genres: ["Qawwali"],
    });
    expect(await profiles.getProfile(id)).toMatchObject({
      artist_name: "Hasan",
      languages: ["english"],
      custom_genres: ["Qawwali"],
    });
    await artist.post("/me/deletion", { password: PASSWORD });
    ctx.fakes.clock.advance(16 * 60_000);
    await ctx.core.jobs.runUntilIdle();
    expect(await profiles.getProfile(id)).toEqual(DEFAULTS);
    await profiles.deleteAllForUser(id);
    expect(await profiles.getProfile(id)).toEqual(DEFAULTS);
  });
});
