import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DownloadFailedError,
  fetchMedia,
  safeDownload,
  UnsafeUrlError,
} from "../../src/core/net/download.js";
import { createDiskStorage, type Storage } from "../../src/core/storage/storage.js";
import { FakeNetwork, sendAudio, StubServer } from "../fakes/network.js";
import { wavBytes } from "../support/fixtures.js";

const AUDIO = wavBytes(4096);
const CAP = 64 * 1024;
const options = { max_bytes: CAP, timeout_ms: 2_000, accept: ["audio/"] };

let root: string;
let storage: Storage;
const server = new StubServer();
const network = new FakeNetwork(server);
const download = (link: string, extra: Partial<typeof options> = {}) =>
  safeDownload({ storage, network }, link, { ...options, ...extra });

async function tempFiles(): Promise<string[]> {
  return readdir(join(root, "tmp")).catch(() => []);
}

async function refusedWith(link: string, reason: UnsafeUrlError["reason"]): Promise<void> {
  const error: unknown = await download(link).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(UnsafeUrlError);
  expect(error instanceof UnsafeUrlError ? error.reason : null).toBe(reason);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "barz-download-"));
  storage = createDiskStorage(root);
  await server.start();
  network.hosts.set("beats.example", ["93.184.216.34"]);
  network.hosts.set("local.example", ["127.0.0.1"]);
  network.hosts.set("mixed.example", ["93.184.216.34", "10.0.0.7"]);
  server.route("/beat.wav", sendAudio(AUDIO));
  server.route("/page", (_req, res) => {
    res.writeHead(200, { "content-type": "text/html" }).end("<html></html>");
  });
  server.route("/to-private", (_req, res) => {
    res.writeHead(302, { location: "https://local.example/beat.wav" }).end();
  });
  server.route("/to-http", (_req, res) => {
    res.writeHead(302, { location: "http://beats.example/beat.wav" }).end();
  });
  server.route("/hop", (_req, res) => {
    res.writeHead(302, { location: "/beat.wav" }).end();
  });
  server.route("/loop", (_req, res) => {
    res.writeHead(302, { location: "/loop" }).end();
  });
  server.route("/endless", (_req, res) => {
    res.writeHead(200, { "content-type": "audio/mpeg" });
    res.write(Buffer.alloc(CAP));
    res.end(Buffer.alloc(1024));
  });
  server.route("/declared-big", (_req, res) => {
    res.writeHead(200, { "content-type": "audio/mpeg", "content-length": String(CAP + 1) });
    res.end();
  });
  server.route("/slow", (_req, res) => {
    res.writeHead(200, { "content-type": "audio/mpeg" });
    res.write(Buffer.alloc(16));
  });
  server.route("/media/file.ogg", (req, res) => {
    if (req.headers["x-api-key"] !== "test-only-waha-key") {
      res.writeHead(401).end();
      return;
    }
    sendAudio(AUDIO, "application/octet-stream")(req, res);
  });
  server.route("/media/moved", (_req, res) => {
    res.writeHead(302, { location: "/media/file.ogg" }).end();
  });
});

afterAll(async () => {
  await server.stop();
  await rm(root, { recursive: true, force: true });
});

describe("J-CORE-18 safe downloader", () => {
  it("fetches a public audio link into a temp file with its content type", async () => {
    const file = await download("https://beats.example/beat.wav");
    expect(file.content_type).toBe("audio/wav");
    expect(file.bytes).toBe(AUDIO.length);
    expect(await readFile(file.temp_path)).toEqual(AUDIO);
    expect(network.opened.at(-1)).toEqual({ host: "beats.example", address: "93.184.216.34" });
    await storage.deleteTemp(file.temp_path);
  });

  it.each([
    "http://beats.example/beat.wav",
    "https://beats.example:8443/beat.wav",
    "https://user:pass@beats.example/beat.wav",
    "not a url",
  ])("refuses the link shape %s", async (link) => {
    await refusedWith(link, "scheme");
  });

  it.each([
    "https://127.0.0.1/beat.wav",
    "https://10.0.0.1/beat.wav",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/beat.wav",
    "https://[::ffff:10.0.0.1]/beat.wav",
    "https://2130706433/beat.wav",
    "https://0x7f.1/beat.wav",
    "https://local.example/beat.wav",
    "https://mixed.example/beat.wav",
  ])("refuses %s before connecting", async (link) => {
    const opened = network.opened.length;
    await refusedWith(link, "address");
    expect(network.opened).toHaveLength(opened);
  });

  it("follows a redirect and checks every hop again", async () => {
    const file = await download("https://beats.example/hop");
    expect(file.bytes).toBe(AUDIO.length);
    await storage.deleteTemp(file.temp_path);
    await refusedWith("https://beats.example/to-private", "address");
    await refusedWith("https://beats.example/to-http", "scheme");
    await expect(download("https://beats.example/loop")).rejects.toBeInstanceOf(
      DownloadFailedError,
    );
  });

  it("refuses a page before reading it, and a body past the cap with no temp file left", async () => {
    await refusedWith("https://beats.example/page", "content_type");
    await refusedWith("https://beats.example/declared-big", "too_large");
    await refusedWith("https://beats.example/endless", "too_large");
    expect(await tempFiles()).toEqual([]);
  });

  it("stops a slow body at the time limit and leaves nothing behind", async () => {
    const error: unknown = await download("https://beats.example/slow", { timeout_ms: 300 }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DownloadFailedError);
    expect(await tempFiles()).toEqual([]);
  });
});

describe("WhatsApp media fetcher", () => {
  const media = (link: string, apiKey: string | null = "test-only-waha-key") =>
    fetchMedia({ storage }, link, {
      origin: server.origin,
      api_key: apiKey,
      max_bytes: CAP,
      timeout_ms: 2_000,
    });

  it("downloads only from the gateway origin, with its key and no redirects", async () => {
    const file = await media(`${server.origin}/media/file.ogg`);
    expect(file.bytes).toBe(AUDIO.length);
    await storage.deleteTemp(file.temp_path);
    await expect(media("https://evil.example/media/file.ogg")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(media(`${server.origin}/media/moved`)).rejects.toBeInstanceOf(DownloadFailedError);
    await expect(media(`${server.origin}/media/file.ogg`, null)).rejects.toBeInstanceOf(
      DownloadFailedError,
    );
    expect(await tempFiles()).toEqual([]);
  });
});
