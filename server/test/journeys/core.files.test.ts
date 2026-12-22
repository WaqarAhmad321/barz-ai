import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { readdirSync, readlinkSync } from "node:fs";
import { readdir, utimes, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MIB, problemDetails, type UploadKind } from "@barz/shared";
import { getRequestUser } from "../../src/core/http/session.js";
import { APP_ORIGIN, buildTestApp, type TestApp, type TestUser } from "../support/app.js";
import { captureLogger, pdfBytes, pngBytes, wavBytes } from "../support/fixtures.js";

const DAY_MS = 24 * 60 * 60 * 1_000;
const QUOTA_BYTES = 10 * MIB;

let ctx: TestApp;
let owner: TestUser;
let other: TestUser;
const logs = captureLogger();

beforeAll(async () => {
  ctx = await buildTestApp({
    logger: logs.logger,
    env: { STORAGE_QUOTA_BYTES: String(QUOTA_BYTES) },
    hooks: {
      mountRoutes(router, core) {
        router.put("/test-uploads/:kind", async (req, res) => {
          const user = getRequestUser(req);
          const kind: UploadKind = req.params.kind === "avatar" ? "avatar" : "beat";
          const received = await core.files.receiveUpload(req, user.id, kind);
          const file = await core.files.storeUpload(user.id, received);
          res.status(201).json({ id: file.id, download_name: file.download_name, ext: file.ext });
        });
      },
    },
  });
  owner = ctx.createUser();
  other = ctx.createUser();
});

afterAll(async () => {
  await ctx.close();
});

function bytesOf(body: unknown): Buffer {
  if (!Buffer.isBuffer(body)) {
    throw new Error("Expected a binary response body.");
  }
  return body;
}

async function tempFiles(): Promise<string[]> {
  return (await readdir(join(ctx.storageDir, "tmp")).catch(() => [])).filter((name) =>
    name.endsWith(".part"),
  );
}

// Linux only: the server runs in this process, so its open files show under /proc/self/fd.
function isOpenNow(path: string): boolean {
  const name = basename(path);
  return readdirSync("/proc/self/fd").some((fd) => {
    try {
      return readlinkSync(`/proc/self/fd/${fd}`).includes(name);
    } catch {
      return false;
    }
  });
}

async function fileCount(): Promise<number> {
  return ctx.db.collection("files").countDocuments();
}

function upload(user: TestUser, kind: string) {
  return request(ctx.app)
    .put(`/api/v1/test-uploads/${kind}`)
    .set("Origin", APP_ORIGIN)
    .set("Cookie", user.cookie);
}

describe("J-CORE-04 file streaming", () => {
  const audio = wavBytes(4_000);
  let fileId: string;

  beforeAll(async () => {
    const file = await ctx.core.files.storeBuffer(owner.id, "take", audio, {
      mime: "audio/wav",
      ext: "wav",
      download_name: "Dhoka (Master).wav",
    });
    fileId = file.id;
  });

  const get = (user: TestUser) =>
    request(ctx.app).get(`/api/v1/files/${fileId}`).set("Cookie", user.cookie);

  it("streams the whole file to its owner with private, no-cache headers", async () => {
    const response = await get(owner).buffer(true).expect(200);
    expect(response.headers).toMatchObject({
      "content-type": "audio/wav",
      "accept-ranges": "bytes",
      etag: `"${fileId}"`,
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      "content-length": String(audio.length),
    });
    expect(Buffer.compare(bytesOf(response.body), audio)).toBe(0);
  });

  it("answers byte ranges, suffix ranges and 416 past the end", async () => {
    const first = await get(owner).set("Range", "bytes=0-1023").buffer(true).expect(206);
    expect(first.headers["content-range"]).toBe(`bytes 0-1023/${String(audio.length)}`);
    expect(Buffer.compare(bytesOf(first.body), audio.subarray(0, 1024))).toBe(0);

    const tail = await get(owner).set("Range", "bytes=-500").buffer(true).expect(206);
    expect(Buffer.compare(bytesOf(tail.body), audio.subarray(audio.length - 500))).toBe(0);

    const past = await get(owner).set("Range", "bytes=999999999-").expect(416);
    expect(past.headers["content-range"]).toBe(`bytes */${String(audio.length)}`);
    expect(problemDetails.parse(past.body).code).toBe("range_not_satisfiable");
  });

  it("sends the whole file for several ranges, a malformed range or a stale If-Range", async () => {
    await get(owner).set("Range", "bytes=0-10,20-30").expect(200);
    await get(owner).set("Range", "lines=1-2").expect(200);
    await get(owner).set("Range", "bytes=0-10").set("If-Range", '"stale"').expect(200);
  });

  it("answers 304 for a matching If-None-Match and headers only for HEAD", async () => {
    await get(owner).set("If-None-Match", `"${fileId}"`).expect(304);
    const head = await request(ctx.app)
      .head(`/api/v1/files/${fileId}`)
      .set("Cookie", owner.cookie)
      .set("Range", "bytes=0-99")
      .expect(206);
    expect(head.headers["content-length"]).toBe("100");
    expect(head.text).toBeFalsy();
  });

  it("switches to an RFC 6266 attachment with ?download=1, and Range still works", async () => {
    const response = await request(ctx.app)
      .get(`/api/v1/files/${fileId}?download=1`)
      .set("Cookie", owner.cookie)
      .set("Range", "bytes=0-9")
      .expect(206);
    expect(response.headers["content-disposition"]).toBe(
      `attachment; filename="Dhoka (Master).wav"; filename*=UTF-8''Dhoka%20%28Master%29.wav`,
    );
    await request(ctx.app)
      .get(`/api/v1/files/${fileId}?download=2`)
      .set("Cookie", owner.cookie)
      .expect(400);
  });

  it("answers 404 to another artist and for a malformed id, 401 without a session", async () => {
    expect(problemDetails.parse((await get(other).expect(404)).body).code).toBe("not_found");
    await request(ctx.app).get("/api/v1/files/xyz").set("Cookie", owner.cookie).expect(404);
    await request(ctx.app).get(`/api/v1/files/${fileId}`).expect(401);
    await request(ctx.app)
      .delete(`/api/v1/files/${fileId}`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", owner.cookie)
      .expect(405)
      .expect("Allow", "GET, HEAD");
  });

  it("answers 403 email_not_verified to an unverified artist", async () => {
    const unverified = ctx.createUser({ verified: false });
    const response = await get(unverified).expect(403);
    expect(problemDetails.parse(response.body).code).toBe("email_not_verified");
  });
});

describe("J-CORE-09 uploads and quota", () => {
  it("stores an upload under a random key and keeps only a sanitised name", async () => {
    const response = await upload(owner, "beat")
      .attach("file", wavBytes(2_000), "../../x")
      .expect(201);
    expect(response.body).toMatchObject({ download_name: "x", ext: "wav" });
    const stored = await ctx.db.collection("files").findOne({ download_name: "x" });
    expect(stored?.storage_key).toMatch(/^beat\/[0-9a-f]{2}\/[0-9a-f]{32}\.wav$/);
    expect(await tempFiles()).toEqual([]);
  });

  it("answers 400 upload_missing with no file part or two of them", async () => {
    const none = await upload(owner, "avatar").field("note", "no file").expect(400);
    expect(problemDetails.parse(none.body).code).toBe("upload_missing");
    const two = await upload(owner, "avatar")
      .attach("file", pngBytes(), "a.png")
      .attach("file", pngBytes(), "b.png")
      .expect(400);
    expect(problemDetails.parse(two.body).code).toBe("upload_missing");
    expect(await tempFiles()).toEqual([]);
  });

  it("answers 415 by magic bytes, never by name or declared type", async () => {
    const avatar = await upload(owner, "avatar")
      .attach("file", pdfBytes(), { filename: "me.png", contentType: "image/png" })
      .expect(415);
    expect(problemDetails.parse(avatar.body).code).toBe("unsupported_image_format");
    const beat = await upload(owner, "beat")
      .attach("file", pdfBytes(), { filename: "beat.mp3", contentType: "audio/mpeg" })
      .expect(415);
    expect(problemDetails.parse(beat.body).code).toBe("unsupported_audio_format");
    const wrongType = await upload(owner, "beat")
      .set("Content-Type", "application/json")
      .send({ file: "no" })
      .expect(415);
    expect(problemDetails.parse(wrongType.body).code).toBe("unsupported_media_type");
    expect(await tempFiles()).toEqual([]);
  });

  it("answers 413 file_too_large from Content-Length and when a stream passes the cap", async () => {
    const declared = await upload(owner, "avatar")
      .attach("file", Buffer.concat([pngBytes(), Buffer.alloc(6 * MIB)]), "big.png")
      .expect(413);
    expect(problemDetails.parse(declared.body).code).toBe("file_too_large");

    const streamed = await rawUpload(
      owner,
      "avatar",
      Buffer.concat([pngBytes(), Buffer.alloc(6 * MIB)]),
    );
    expect(streamed.status).toBe(413);
    expect(streamed.body).toContain("file_too_large");
    expect(await tempFiles()).toEqual([]);
  });

  it("answers 413 at the cap without reading the rest of an endless stream", async () => {
    const result = await endlessUpload(owner, "avatar", 64 * MIB);
    expect(result.status).toBe(413);
    expect(result.body).toContain("file_too_large");
    expect(result.sentAll).toBe(false);
    await expect.poll(tempFiles, { timeout: 3_000 }).toEqual([]);
  });

  it("answers 413 quota_exceeded near the quota, and deleting a file frees the space", async () => {
    const artist = ctx.createUser();
    const big = await ctx.core.files.storeBuffer(
      artist.id,
      "beat",
      wavBytes(QUOTA_BYTES - 200_000),
      {
        mime: "audio/wav",
        ext: "wav",
      },
    );
    const refused = await upload(artist, "beat")
      .attach("file", wavBytes(300_000), "b.wav")
      .expect(413);
    expect(problemDetails.parse(refused.body).code).toBe("quota_exceeded");
    expect(await ctx.core.files.deleteFileForOwner(other.id, big.id)).toBe(false);
    expect(await ctx.core.files.deleteFileForOwner(artist.id, big.id)).toBe(true);
    await upload(artist, "beat").attach("file", wavBytes(300_000), "b.wav").expect(201);
    await request(ctx.app).get(`/api/v1/files/${big.id}`).set("Cookie", artist.cookie).expect(404);
  });

  it("deletes the temp file and records nothing when the client disconnects", async () => {
    const before = await fileCount();
    await abortedUpload(owner, "beat", wavBytes(2 * MIB));
    await expect.poll(tempFiles, { timeout: 3_000 }).toEqual([]);
    expect(await fileCount()).toBe(before);
  });

  it("deletes a cut-off upload's temp file only after its write stream closed", async () => {
    const storage = ctx.core.storage;
    const deleteTemp = storage.deleteTemp.bind(storage);
    const openWhenDeleted: boolean[] = [];
    const spy = vi.spyOn(storage, "deleteTemp").mockImplementation((tempPath) => {
      openWhenDeleted.push(isOpenNow(tempPath));
      return deleteTemp(tempPath);
    });
    try {
      await abortedUpload(owner, "beat", wavBytes(2 * MIB));
      await expect.poll(() => openWhenDeleted.length, { timeout: 3_000 }).toBe(1);
    } finally {
      spy.mockRestore();
    }
    expect(openWhenDeleted).toEqual([false]);
    await expect.poll(tempFiles, { timeout: 3_000 }).toEqual([]);
  });

  it("answers 401 to an anonymous upload", async () => {
    await request(ctx.app)
      .put("/api/v1/test-uploads/beat")
      .set("Origin", APP_ORIGIN)
      .attach("file", wavBytes(100), "a.wav")
      .expect(401);
  });
});

describe("J-CORE-10 storage cleanup", () => {
  it("removes old orphans and temp files, keeps young ones, logs records without files", async () => {
    const storage = ctx.core.storage;
    const now = ctx.fakes.clock.now();
    const old = new Date(now.getTime() - DAY_MS - 60_000);
    const young = new Date(now.getTime() - 60 * 60 * 1_000);

    const oldOrphan = storage.newKey("beat", "wav");
    await storage.put(oldOrphan, wavBytes(100));
    await utimes(join(storage.root, oldOrphan), old, old);
    const youngOrphan = storage.newKey("beat", "wav");
    await storage.put(youngOrphan, wavBytes(100));
    await utimes(join(storage.root, youngOrphan), young, young);
    const oldTemp = await storage.newTempPath();
    await writeFile(oldTemp, "partial");
    await utimes(oldTemp, old, old);
    const recorded = await ctx.core.files.storeBuffer(owner.id, "take", wavBytes(100), {
      mime: "audio/wav",
      ext: "wav",
    });
    await utimes(join(storage.root, recorded.storage_key), old, old);
    const lost = await ctx.core.files.storeBuffer(owner.id, "take", wavBytes(100), {
      mime: "audio/wav",
      ext: "wav",
    });
    await storage.delete(lost.storage_key);

    await ctx.core.jobs.enqueue("cleanup_storage", {}, null);
    await ctx.core.jobs.runUntilIdle();

    expect(await storage.stat(oldOrphan)).toBeNull();
    expect(await storage.stat(youngOrphan)).not.toBeNull();
    expect(await storage.stat(recorded.storage_key)).not.toBeNull();
    expect(await tempFiles()).toEqual([]);
    expect(logs.output()).toContain(`"file_id":"${lost.id}"`);
    expect(logs.output()).toContain('"msg":"ops_summary"');
    expect(
      await ctx.db.collection("files").countDocuments({ _id: new Types.ObjectId(lost.id) }),
    ).toBe(1);
  });

  it("keeps old orphans when the sweep is off, so a shared storage folder survives", async () => {
    const shared = await buildTestApp({ env: { STORAGE_ORPHAN_SWEEP: "false" } });
    try {
      const storage = shared.core.storage;
      const old = new Date(shared.fakes.clock.now().getTime() - DAY_MS - 60_000);
      const otherDatabasesFile = storage.newKey("beat", "wav");
      await storage.put(otherDatabasesFile, wavBytes(100));
      await utimes(join(storage.root, otherDatabasesFile), old, old);

      await shared.core.jobs.enqueue("cleanup_storage", {}, null);
      await shared.core.jobs.runUntilIdle();

      expect(await storage.stat(otherDatabasesFile)).not.toBeNull();
    } finally {
      await shared.close();
    }
  });
});

interface RawResponse {
  status: number;
  body: string;
}

const BOUNDARY = "barz-test-boundary";

function multipartHead(filename: string): Buffer {
  return Buffer.from(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
}

async function withServer<T>(run: (port: number) => Promise<T>): Promise<T> {
  const server = ctx.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The test server has no port.");
  }
  try {
    return await run(address.port);
  } finally {
    server.close();
  }
}

function rawUpload(user: TestUser, kind: string, content: Buffer): Promise<RawResponse> {
  return withServer(
    (port) =>
      new Promise((resolve, reject) => {
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port,
            method: "PUT",
            path: `/api/v1/test-uploads/${kind}`,
            headers: {
              Origin: APP_ORIGIN,
              Cookie: user.cookie,
              "Content-Type": `multipart/form-data; boundary=${BOUNDARY}`,
              "Transfer-Encoding": "chunked",
            },
          },
          (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("error", () => undefined);
            res.on("data", (chunk: string) => (body += chunk));
            res.on("end", () => {
              resolve({ status: res.statusCode ?? 0, body });
            });
          },
        );
        req.on("error", (error) => {
          if (!("code" in error && error.code === "ECONNRESET")) {
            reject(error);
          }
        });
        req.write(multipartHead("big.png"));
        req.write(content);
        req.end(Buffer.from(`\r\n--${BOUNDARY}--\r\n`));
      }),
  );
}

function abortedUpload(user: TestUser, kind: string, content: Buffer): Promise<void> {
  return withServer(
    (port) =>
      new Promise((resolve) => {
        const req = httpRequest({
          host: "127.0.0.1",
          port,
          method: "PUT",
          path: `/api/v1/test-uploads/${kind}`,
          headers: {
            Origin: APP_ORIGIN,
            Cookie: user.cookie,
            "Content-Type": `multipart/form-data; boundary=${BOUNDARY}`,
            "Content-Length": String(content.length * 2),
          },
        });
        req.on("error", () => {
          resolve();
        });
        req.write(multipartHead("half.wav"));
        req.write(content, () => {
          setTimeout(() => {
            req.destroy();
            setTimeout(resolve, 200);
          }, 200);
        });
      }),
  );
}

interface EndlessUploadResult extends RawResponse {
  sentAll: boolean;
}

const STREAM_CHUNK_BYTES = 64 * 1024;

// Streams up to totalBytes, waiting for drain, and stops once the server has answered.
function endlessUpload(
  user: TestUser,
  kind: string,
  totalBytes: number,
): Promise<EndlessUploadResult> {
  return withServer(
    (port) =>
      new Promise((resolve, reject) => {
        let answered = false;
        let sentAll = false;
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port,
            method: "PUT",
            path: `/api/v1/test-uploads/${kind}`,
            headers: {
              Origin: APP_ORIGIN,
              Cookie: user.cookie,
              "Content-Type": `multipart/form-data; boundary=${BOUNDARY}`,
              "Transfer-Encoding": "chunked",
            },
          },
          (res) => {
            answered = true;
            let body = "";
            res.setEncoding("utf8");
            res.on("error", () => undefined);
            res.on("data", (chunk: string) => (body += chunk));
            res.on("end", () => {
              req.destroy();
              resolve({ status: res.statusCode ?? 0, body, sentAll });
            });
          },
        );
        req.on("error", (error) => {
          if (!answered) {
            reject(error);
          }
        });
        const chunk = Buffer.alloc(STREAM_CHUNK_BYTES);
        const send = async () => {
          req.write(Buffer.concat([multipartHead("big.png"), pngBytes()]));
          for (let sent = 0; sent < totalBytes && !answered; sent += chunk.length) {
            if (!req.write(chunk)) {
              await Promise.race([once(req, "drain"), once(req, "close")]);
            }
          }
          if (!answered) {
            sentAll = true;
            req.end(Buffer.from(`\r\n--${BOUNDARY}--\r\n`));
          }
        };
        send().catch(() => undefined);
      }),
  );
}
