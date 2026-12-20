import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { beatPage, type Beat } from "@barz/shared";
import { AudioRejectedError } from "../../src/core/integrations/audio-service.js";
import { UPLOAD_POLICY } from "../../src/modules/beats/import.js";
import { beatsModule } from "../../src/modules/beats/index.js";
import { FakeNetwork, sendAudio, StubServer } from "../fakes/network.js";
import { PASSWORD, expectProblem, type AuthTestApp } from "./auth.harness.js";
import { installAudioFakes, uniqueWav } from "./beats.harness.js";
import type { Artist } from "./songs.harness.js";
import {
  buildWhatsappTestApp,
  linkPhone,
  newPhone,
  say,
  whatsappArtist,
} from "./whatsapp.harness.js";

const EVENTS_PATH = "/webhook/barz-events";
const EVENTS_TOKEN = "test-only-n8n-events-token-0123456789abcdef";
const WAHA_KEY = "test-only-waha-key";
const RIGHTS = "only import beats you have the rights to use";
const MINUTE_MS = 60_000;

const eventBody = z.object({
  event: z.enum(["beat_imported", "beat_import_failed"]),
  phone: z.string(),
  text: z.string(),
  data: z.record(z.string(), z.unknown()),
});

const server = new StubServer();
const network = new FakeNetwork(server);
const n8nStatuses: number[] = [];
let ctx: AuthTestApp;
let mediaCount = 0;

function events() {
  return server.requestsTo(EVENTS_PATH).map((req) => eventBody.parse(JSON.parse(req.body)));
}

// A WAHA media URL serving fresh audio bytes.
function wahaFile(bytes: Buffer = uniqueWav(), contentType = "audio/ogg"): string {
  mediaCount += 1;
  const path = `/api/files/default/media-${String(mediaCount)}.wav`;
  server.route(path, (req, res) => {
    if (req.headers["x-api-key"] !== WAHA_KEY) {
      res.writeHead(401).end();
      return;
    }
    sendAudio(bytes, contentType)(req, res);
  });
  return `${server.origin}${path}`;
}

function webFile(name: string, bytes: Buffer = uniqueWav(), contentType = "audio/mpeg"): string {
  server.route(`/${name}`, sendAudio(bytes, contentType));
  return `https://beats.example/${name}`;
}

async function beatsOf(artist: Artist): Promise<Beat[]> {
  const response = await artist.browser.get("/beats?limit=100");
  expect(response.status).toBe(200);
  return beatPage.parse(response.body).items;
}

async function tempFiles(app: AuthTestApp): Promise<string[]> {
  return readdir(join(app.storageDir, "tmp")).catch(() => []);
}

// `phone` as WhatsApp spells it, `e164` as BARZ stores and sends it.
async function linkedArtist(
  app: AuthTestApp,
): Promise<{ artist: Artist; phone: string; e164: string }> {
  const artist = await whatsappArtist(app);
  const phone = await linkPhone(app, artist, newPhone());
  return { artist, phone, e164: `+${phone}` };
}

const media = (url: string, mime = "audio/ogg", filename: string | null = null) => ({
  media: { url, mime, filename },
});

beforeAll(async () => {
  await server.start();
  server.route(EVENTS_PATH, (_req, res) => {
    res.writeHead(n8nStatuses.shift() ?? 200, { "content-type": "application/json" }).end("{}");
  });
  network.hosts.set("beats.example", ["93.184.216.34"]);
  network.hosts.set("local.example", ["127.0.0.1"]);
  server.route("/page.mp3", (_req, res) => {
    res.writeHead(200, { "content-type": "text/html" }).end("<html></html>");
  });
  server.route("/to-private.mp3", (_req, res) => {
    res.writeHead(302, { location: "https://local.example/beat.mp3" }).end();
  });
  server.route("/huge.mp3", sendAudio(Buffer.alloc(1024 * 1024 + 10), "audio/mpeg"));
  server.route("/noise.mp3", sendAudio(Buffer.from("not audio at all ".repeat(400)), "audio/mpeg"));
  ctx = await buildWhatsappTestApp({
    network,
    env: {
      WHATSAPP_MEDIA_ORIGIN: server.origin,
      WAHA_API_KEY: WAHA_KEY,
      N8N_EVENTS_URL: `${server.origin}${EVENTS_PATH}`,
      N8N_EVENTS_TOKEN: EVENTS_TOKEN,
      BEAT_IMPORT_YOUTUBE: "true",
      BEAT_IMPORT_MAX_MB: "1",
    },
  });
  installAudioFakes(ctx);
  ctx.fakes.audio.always("/v1/import/youtube", async (body: unknown) => {
    const { output_key } = z.object({ output_key: z.string() }).parse(body);
    await ctx.core.storage.put(output_key, uniqueWav());
    return { duration_s: 95, title: "Lahore Nights" };
  });
});

beforeEach(() => {
  n8nStatuses.length = 0;
});

afterAll(async () => {
  await ctx.close();
  await server.stop();
});

describe("J-WA-08 beats from WhatsApp and J-BEAT-10 import", () => {
  it("imports an audio attachment and tells the artist when it is ready", async () => {
    const { artist, phone, e164 } = await linkedArtist(ctx);
    const answer = await say(ctx, phone, "Raat ki beat", media(wahaFile()));
    expect(answer.reply).toContain("Beat import ho rahi hai");
    expect(answer.reply).toContain(RIGHTS);
    const before = events().length;
    await ctx.core.jobs.runUntilIdle();
    const [beat] = await beatsOf(artist);
    expect(beat).toMatchObject({
      title: "Raat ki beat",
      import_source: "attachment",
      status: "ready",
      license_note: "Imported from WhatsApp",
      bpm: 92,
    });
    const sent = events().slice(before);
    expect(sent.map((event) => ({ ...event, text: "" }))).toEqual([
      {
        event: "beat_imported",
        phone: e164,
        text: "",
        data: { beat_id: beat?.id, title: "Raat ki beat", bpm: 92 },
      },
    ]);
    expect(sent[0]?.text).toContain("Beat 'Raat ki beat' library mein aa gayi ✅ 92 BPM");
    expect(server.requestsTo(EVENTS_PATH).at(-1)?.headers["x-integration-token"]).toBe(
      EVENTS_TOKEN,
    );
    expect(await tempFiles(ctx)).toEqual([]);

    const other = await whatsappArtist(ctx);
    expect((await other.browser.get(`/beats/${beat?.id ?? ""}`)).status).toBe(404);
    expect(await beatsOf(other)).toEqual([]);
  });

  it("imports a direct audio link and a YouTube link", async () => {
    const { artist, phone, e164 } = await linkedArtist(ctx);
    expect((await say(ctx, phone, `beat ${webFile("night-drive.mp3")}`)).reply).toContain(RIGHTS);
    expect((await say(ctx, phone, "beat https://youtu.be/dQw4w9WgXcQ")).reply).toContain(
      "Beat import ho rahi hai",
    );
    await ctx.core.jobs.runUntilIdle();
    const beats = await beatsOf(artist);
    expect(beats.map((beat) => [beat.title, beat.import_source, beat.license_note]).sort()).toEqual(
      [
        ["Lahore Nights", "youtube", "Imported from youtu.be"],
        ["night-drive", "link", "Imported from beats.example"],
      ],
    );
    const youtubeCall = ctx.fakes.audio.calls.filter((call) => call.path === "/v1/import/youtube");
    const { output_key } = z.object({ output_key: z.string() }).parse(youtubeCall.at(-1)?.body);
    expect(await ctx.core.storage.stat(output_key)).toBeNull();
    expect(
      events()
        .filter((event) => event.phone === e164)
        .map((event) => event.event),
    ).toEqual(["beat_imported", "beat_imported"]);
  });

  it("answers other links, non-audio attachments and voice notes without importing", async () => {
    const { artist, phone } = await linkedArtist(ctx);
    expect((await say(ctx, phone, "beat https://beats.example/my-page")).reply).toContain(
      "idea mein save kar diya",
    );
    expect((await say(ctx, phone, null, media(wahaFile(), "image/jpeg"))).reply).toContain(
      "Sirf audio files",
    );
    const voice = { media: { url: wahaFile(), mime: "audio/ogg", voice: true } };
    expect((await say(ctx, phone, null, voice)).reply).toContain("Voice notes");
    await ctx.core.jobs.runUntilIdle();
    expect(await beatsOf(artist)).toEqual([]);
    const ideas = await artist.browser.get("/ideas");
    expect(JSON.stringify(ideas.body)).toContain("https://beats.example/my-page");
  });

  it.each([
    ["https://10.0.0.1/beat.mp3", "download_failed"],
    ["http://beats.example/beat.mp3", "download_failed"],
    ["https://local.example/beat.mp3", "download_failed"],
    ["https://beats.example/to-private.mp3", "download_failed"],
    ["https://beats.example/page.mp3", "not_audio"],
    ["https://beats.example/huge.mp3", "too_large"],
    ["https://beats.example/noise.mp3", "unsupported_audio_format"],
  ])("fails %s with %s and leaves nothing behind", async (url, reason) => {
    const { artist, e164 } = await linkedArtist(ctx);
    await beatsModule(ctx.core).imports.enqueueImport(artist.id, {
      source: "link",
      url,
      notify: "whatsapp",
    });
    await ctx.core.jobs.runUntilIdle();
    expect(await beatsOf(artist)).toEqual([]);
    expect(await tempFiles(ctx)).toEqual([]);
    const sent = events().filter((event) => event.phone === e164);
    expect(sent).toEqual([
      expect.objectContaining({ event: "beat_import_failed", data: { reason, title: null } }),
    ]);
    expect(sent[0]?.text).toContain("Beat import nahi ho saki");
  });

  it("fails a video over 10 minutes, a duplicate and an import over quota", async () => {
    const { artist, phone, e164 } = await linkedArtist(ctx);
    const imports = beatsModule(ctx.core).imports;
    ctx.fakes.audio.respond("/v1/import/youtube", new AudioRejectedError("too_long", 422));
    await imports.enqueueImport(artist.id, {
      source: "youtube",
      url: "https://www.youtube.com/watch?v=long",
      notify: "whatsapp",
    });
    const bytes = uniqueWav();
    await say(ctx, phone, "Pehli", media(wahaFile(bytes)));
    await ctx.core.jobs.runUntilIdle();
    await say(ctx, phone, "Doosri", media(wahaFile(bytes)));
    await ctx.core.jobs.runUntilIdle();
    const filler = await ctx.db.collection("files").insertOne({
      owner_id: new Types.ObjectId(artist.id),
      kind: "beat",
      bytes: ctx.config.storage.quotaBytes,
      created_at: new Date(),
    });
    await say(ctx, phone, "Teesri", media(wahaFile()));
    await ctx.core.jobs.runUntilIdle();
    await ctx.db.collection("files").deleteOne({ _id: filler.insertedId });

    expect((await beatsOf(artist)).map((beat) => beat.title)).toEqual(["Pehli"]);
    const failures = events()
      .filter((event) => event.phone === e164 && event.event === "beat_import_failed")
      .map((event) => event.data);
    expect(failures).toEqual([
      { reason: "too_long", title: null },
      { reason: "duplicate_beat", title: "Pehli" },
      { reason: "quota_exceeded", title: null },
    ]);
    expect(await tempFiles(ctx)).toEqual([]);
  });

  it("sends one notice per import: none on a re-run, BPM unknown, or a processing failure", async () => {
    const { artist, e164 } = await linkedArtist(ctx);
    const imports = beatsModule(ctx.core).imports;
    const mine = () => events().filter((event) => event.phone === e164);
    await imports.enqueueImport(artist.id, {
      source: "attachment",
      url: wahaFile(),
      title: "Pehla",
      notify: "whatsapp",
    });
    await ctx.core.jobs.runUntilIdle();
    const [ready] = await beatsOf(artist);
    const patched = await artist.browser.patch(`/beats/${ready?.id ?? ""}`, { bpm_confirmed: 140 });
    expect(patched.status).toBe(200);
    await ctx.core.jobs.runUntilIdle();
    expect(mine().map((event) => event.event)).toEqual(["beat_imported"]);

    ctx.fakes.audio.respond("/v1/analyze/beat", new AudioRejectedError("audio_unreadable", 422));
    await imports.enqueueImport(artist.id, {
      source: "attachment",
      url: wahaFile(),
      title: "Doosra",
      notify: "whatsapp",
    });
    await ctx.core.jobs.runUntilIdle();
    expect(mine().at(-1)?.data).toMatchObject({ title: "Doosra", bpm: null });

    ctx.fakes.audio.respond("/v1/ingest/audio", new AudioRejectedError("audio_unreadable", 422));
    await imports.enqueueImport(artist.id, {
      source: "attachment",
      url: wahaFile(),
      title: "Teesra",
      notify: "whatsapp",
    });
    await ctx.core.jobs.runUntilIdle();
    expect(mine().at(-1)).toMatchObject({
      event: "beat_import_failed",
      data: { reason: "processing_failed", title: null },
    });
    expect(mine()).toHaveLength(3);
  });

  it("shares the 30-an-hour upload limit and never makes two beats on a retry", async () => {
    const { artist, phone } = await linkedArtist(ctx);
    const bytes = uniqueWav();
    const url = wahaFile(bytes);
    await say(ctx, phone, "Ek", media(url));
    await ctx.core.jobs.runUntilIdle();
    const retried = await ctx.core.jobs.enqueue(
      "import_beat",
      { source: "attachment", url, title: "Ek", filename: null, notify: "whatsapp" },
      artist.id,
    );
    await ctx.db
      .collection("jobs")
      .updateOne({ _id: new Types.ObjectId(retried.id) }, { $set: { attempts: 1 } });
    const before = events().length;
    await ctx.core.jobs.runUntilIdle();
    expect(await beatsOf(artist)).toHaveLength(1);
    expect(events().slice(before)).toEqual([]);

    for (let used = 1; used < UPLOAD_POLICY.limit; used += 1) {
      await ctx.core.limits.hit(UPLOAD_POLICY, artist.id);
    }
    expect((await say(ctx, phone, null, media(wahaFile()))).reply).toContain("Thori der baad");
    const upload = await artist.browser.postFile("/beats", uniqueWav(), "x.wav", "audio/wav");
    expectProblem(upload, 429, "rate_limited");
  });
});

describe("J-CORE-17 integration events", () => {
  it("retries a 5xx, stops at a 4xx and drops the event of an unlinked artist", async () => {
    const { artist, e164 } = await linkedArtist(ctx);
    const data = { reason: "download_failed", title: null };
    n8nStatuses.push(500, 200);
    await ctx.core.events.enqueue("beat_import_failed", artist.id, data);
    await ctx.core.jobs.runUntilIdle();
    ctx.fakes.clock.advance(20 * MINUTE_MS);
    await ctx.core.jobs.runUntilIdle();
    expect(events().filter((event) => event.phone === e164)).toHaveLength(2);

    n8nStatuses.push(400);
    await ctx.core.events.enqueue("beat_import_failed", artist.id, data);
    await ctx.core.jobs.runUntilIdle();
    ctx.fakes.clock.advance(20 * MINUTE_MS);
    await ctx.core.jobs.runUntilIdle();
    expect(events().filter((event) => event.phone === e164)).toHaveLength(3);
    const failed = await ctx.db
      .collection("jobs")
      .findOne({ type: "send_integration_event", status: "failed" });
    expect(failed?.error).toMatchObject({ code: "event_refused" });

    expect((await artist.browser.delete("/me/whatsapp")).status).toBe(204);
    await ctx.core.events.enqueue("beat_import_failed", artist.id, data);
    await ctx.core.jobs.runUntilIdle();
    expect(events().filter((event) => event.phone === e164)).toHaveLength(3);
  });
});

describe("J-BEAT-11 import and account deletion", () => {
  it("a queued import for a deleted account creates nothing and sends nothing", async () => {
    const { artist, phone, e164 } = await linkedArtist(ctx);
    expect((await say(ctx, phone, "Last", media(wahaFile()))).reply).toContain(RIGHTS);
    const scheduled = await artist.browser.post("/me/deletion", { password: PASSWORD });
    expect(scheduled.status).toBe(202);
    ctx.fakes.clock.advance(16 * MINUTE_MS);
    await ctx.core.jobs.runUntilIdle();
    expect(
      await ctx.db.collection("beats").countDocuments({ owner_id: new Types.ObjectId(artist.id) }),
    ).toBe(0);
    expect(
      await ctx.db.collection("files").countDocuments({ owner_id: new Types.ObjectId(artist.id) }),
    ).toBe(0);
    expect(events().filter((event) => event.phone === e164)).toEqual([]);
  });
});

describe("imports with YouTube off and no n8n", () => {
  let off: AuthTestApp;

  beforeAll(async () => {
    off = await buildWhatsappTestApp({
      network,
      env: { WHATSAPP_MEDIA_ORIGIN: server.origin, WAHA_API_KEY: WAHA_KEY },
    });
    installAudioFakes(off);
  });

  afterAll(async () => {
    await off.close();
  });

  it("refuses YouTube before queueing and imports without any event", async () => {
    const { artist, phone } = await linkedArtist(off);
    const youtube = await say(off, phone, "beat https://www.youtube.com/watch?v=abc");
    expect(youtube.reply).toContain("YouTube import abhi band hai");
    expect(await off.db.collection("jobs").countDocuments({ type: "import_beat" })).toBe(0);
    await expect(
      beatsModule(off.core).imports.enqueueImport(artist.id, {
        source: "youtube",
        url: "https://youtu.be/abc",
      }),
    ).rejects.toThrow("YouTube import is switched off");

    const before = server.requestsTo(EVENTS_PATH).length;
    await say(off, phone, "Chupi", media(wahaFile()));
    await off.core.jobs.runUntilIdle();
    expect((await beatsOf(artist)).map((beat) => beat.title)).toEqual(["Chupi"]);
    expect(await off.db.collection("jobs").countDocuments({ type: "send_integration_event" })).toBe(
      0,
    );
    expect(server.requestsTo(EVENTS_PATH)).toHaveLength(before);
  });
});
