import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose, { Types, type Connection } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { systemClock } from "../../src/core/clock.js";
import { openDatabase } from "../../src/core/db/connection.js";
import { migrateUp } from "../../src/core/db/migrations.js";
import { registerSendEmail } from "../../src/core/email/email.service.js";
import { createJobsRepository } from "../../src/core/jobs/jobs.repository.js";
import { createJobQueue } from "../../src/core/jobs/queue.js";
import { createLogger } from "../../src/core/logger.js";
import { FakeMailer } from "../fakes/mailer.js";
import { APP_ORIGIN, testDatabaseUri, testEnv, uniqueDatabaseName } from "../support/app.js";
import { freePort, startServerProcess, type ServerProcess } from "../support/server-process.js";

const STARTUP_TIMEOUT_MS = 20_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
// main.ts gives running jobs 60% of the shutdown timeout before it releases them.
const JOB_GRACE_MS = 6_000;
const SHUTDOWN_STEP_TIMEOUT_MS = 5_000;
const TRICKLE_CHUNKS = 6;
const TRICKLE_INTERVAL_MS = 250;
const JOURNEY_TIMEOUT_MS = 60_000;
const RECIPIENT = "raat.ka.raja@barz.test";

let storageDir: string;
let silentSmtp: Server;
let smtpPort: number;
const smtpSockets: Socket[] = [];
const SMTP_GREETING = "220 smtp.barz.test ESMTP\r\n";

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), "barz-storage-"));
  silentSmtp = createServer((socket) => {
    smtpSockets.push(socket);
    // The app hangs up on this never-answering server when it shuts down; that reset is the
    // point of the test, and anything else still fails it.
    socket.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "ECONNRESET") throw error;
    });
    socket.write(SMTP_GREETING);
  });
  silentSmtp.listen(0, "127.0.0.1");
  await once(silentSmtp, "listening");
  const address = silentSmtp.address();
  if (address === null || typeof address === "string") {
    throw new Error("The silent SMTP server has no port.");
  }
  smtpPort = address.port;
});

afterAll(async () => {
  for (const socket of smtpSockets) {
    socket.destroy();
  }
  silentSmtp.close();
  await once(silentSmtp, "close");
  await rm(storageDir, { recursive: true, force: true });
});

interface Stack {
  db: Connection;
  dbName: string;
  jobId: string;
}

async function stackWithQueuedEmail(): Promise<Stack> {
  const dbName = uniqueDatabaseName();
  const db = await openDatabase(testDatabaseUri(dbName));
  await migrateUp(db);
  const queue = createJobQueue({
    repository: createJobsRepository(db),
    clock: systemClock,
    logger: createLogger("silent"),
    concurrency: 1,
    pollIntervalMs: 1_000,
  });
  registerSendEmail(queue, new FakeMailer());
  const job = await queue.enqueue(
    "send_email",
    { template: "account_deleted", to: RECIPIENT, data: {} },
    null,
  );
  return { db, dbName, jobId: job.id };
}

async function serverEnv(
  stack: Stack,
  overrides: Record<string, string>,
): Promise<Record<string, string>> {
  return testEnv({
    MONGODB_URI: testDatabaseUri(stack.dbName),
    STORAGE_DIR: storageDir,
    LOG_LEVEL: "info",
    PORT: String(await freePort()),
    JOB_WORKER_ENABLED: "true",
    JOB_POLL_INTERVAL_MS: "100",
    SHUTDOWN_TIMEOUT_MS: String(SHUTDOWN_TIMEOUT_MS),
    ...overrides,
  });
}

function smtpEnv(): Record<string, string> {
  return {
    MAIL_TRANSPORT: "smtp",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpPort),
    SMTP_USER: "barz",
    SMTP_PASSWORD: "not-a-real-password",
  };
}

async function jobOf(stack: Stack) {
  return stack.db.collection("jobs").findOne({ _id: new Types.ObjectId(stack.jobId) });
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  await expect.poll(check, { timeout: timeoutMs, interval: 50 }).toBe(true);
}

interface RawRequest {
  socket: Socket;
  received(): string;
  response: Promise<string>;
}

function rawRequest(port: number, head: string): Promise<RawRequest> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(head);
      let received = "";
      socket.on("data", (chunk: Buffer) => {
        received += chunk.toString("utf8");
      });
      const response = once(socket, "close").then(() => received);
      response.catch(() => undefined);
      resolve({ socket, received: () => received, response });
    });
    socket.once("error", reject);
  });
}

// The final status, after any interim 100 Continue.
function statusOf(response: string): number {
  const statuses = [...response.matchAll(/^HTTP\/1\.1 (\d{3})/gm)].map((match) => Number(match[1]));
  return statuses.find((status) => status >= 200) ?? Number.NaN;
}

async function trickle(socket: Socket, body: string): Promise<void> {
  const size = Math.ceil(body.length / TRICKLE_CHUNKS);
  for (let start = 0; start < body.length; start += size) {
    await new Promise((resolve) => setTimeout(resolve, TRICKLE_INTERVAL_MS));
    socket.write(body.slice(start, start + size));
  }
}

async function refusesConnections(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${String(port)}/api/v1/health`).then(
    () => false,
    () => true,
  );
}

async function close(stack: Stack): Promise<void> {
  if (stack.db.readyState === mongoose.ConnectionStates.connected) {
    await stack.db.dropDatabase();
  }
  await stack.db.close();
}

describe("J-CORE-13 graceful shutdown (real process)", () => {
  let stack: Stack;
  let server: ServerProcess;

  afterAll(async () => {
    server.signal("SIGKILL");
    await server.exited;
    await close(stack);
  });

  it(
    "finishes the in-flight request, answers readiness 503, requeues the job and exits 0",
    async () => {
      stack = await stackWithQueuedEmail();
      const env = await serverEnv(stack, smtpEnv());
      const port = Number(env.PORT);
      server = startServerProcess(env);
      await server.waitForOutput("api listening", STARTUP_TIMEOUT_MS);
      await waitFor(async () => (await jobOf(stack))?.status === "running", 5_000);
      expect(await jobOf(stack)).toMatchObject({ attempts: 1 });

      // server.close() drops a connection whose request has not started parsing, so both heads
      // must be parsed before SIGTERM. The readiness head goes first; the server's 100 Continue
      // to the slow head, written after it, shows the server has read both.
      const readiness = await rawRequest(
        port,
        "GET /api/v1/health/ready HTTP/1.1\r\nHost: 127.0.0.1\r\n",
      );
      const body = JSON.stringify({ bars: "raat ki baat, dil ki saugaat ".repeat(8) });
      const slow = await rawRequest(
        port,
        [
          "POST /api/v1/no-such-route HTTP/1.1",
          "Host: 127.0.0.1",
          `Origin: ${APP_ORIGIN}`,
          "Content-Type: application/json",
          `Content-Length: ${String(Buffer.byteLength(body))}`,
          "Expect: 100-continue",
          "Connection: close",
          "",
          "",
        ].join("\r\n"),
      );
      await waitFor(
        () => Promise.resolve(slow.received().startsWith("HTTP/1.1 100 Continue")),
        SHUTDOWN_STEP_TIMEOUT_MS,
      );

      const signalledAt = Date.now();
      server.signal("SIGTERM");
      const exitedAt = server.exited.then(() => Date.now());
      await server.waitForOutput("shutting down", SHUTDOWN_STEP_TIMEOUT_MS);
      await waitFor(() => refusesConnections(port), SHUTDOWN_STEP_TIMEOUT_MS);

      readiness.socket.write("Connection: close\r\n\r\n");
      const notReady = await readiness.response;
      expect(statusOf(notReady)).toBe(503);
      expect(notReady).toContain('"code":"not_ready"');

      await trickle(slow.socket, body);
      expect(statusOf(await slow.response)).toBe(401);
      const answeredAt = Date.now();

      expect(await server.exited).toBe(0);
      const stoppedAfterMs = (await exitedAt) - signalledAt;
      expect(stoppedAfterMs).toBeGreaterThanOrEqual(JOB_GRACE_MS);
      expect(stoppedAfterMs).toBeLessThan(SHUTDOWN_TIMEOUT_MS);
      expect(await exitedAt).toBeGreaterThanOrEqual(answeredAt);
      const output = server.output();
      const shuttingDownAt = output.indexOf("shutting down");
      const releasedAt = output.indexOf('"outcome":"released"');
      expect(shuttingDownAt).toBeGreaterThan(-1);
      expect(releasedAt).toBeGreaterThan(shuttingDownAt);
      expect(output.indexOf("shutdown complete")).toBeGreaterThan(releasedAt);
      expect(await jobOf(stack)).toMatchObject({
        status: "queued",
        attempts: 0,
        locked_until: null,
        lease_token: null,
      });
      expect(server.output()).not.toContain(RECIPIENT);
      expect(server.output()).not.toContain("not-a-real-password");
    },
    JOURNEY_TIMEOUT_MS,
  );
});

describe("J-CORE-13 restart after a crash (real process)", () => {
  let stack: Stack;
  let mailDir: string;
  let crashed: ServerProcess;
  let restarted: ServerProcess;

  afterAll(async () => {
    for (const child of [crashed, restarted]) {
      child.signal("SIGKILL");
      await child.exited;
    }
    await close(stack);
    await rm(mailDir, { recursive: true, force: true });
  });

  it(
    "recovers the job a killed worker held and sends it on the next start",
    async () => {
      stack = await stackWithQueuedEmail();
      mailDir = await mkdtemp(join(tmpdir(), "barz-mail-"));
      crashed = startServerProcess(await serverEnv(stack, smtpEnv()));
      await crashed.waitForOutput("api listening", STARTUP_TIMEOUT_MS);
      await waitFor(async () => (await jobOf(stack))?.status === "running", 5_000);
      crashed.signal("SIGKILL");
      expect(await crashed.exited).toBeNull();
      expect(await jobOf(stack)).toMatchObject({ status: "running", attempts: 1 });

      const jobs = stack.db.collection("jobs");
      const jobFilter = { _id: new Types.ObjectId(stack.jobId) };
      await jobs.updateOne(jobFilter, { $set: { locked_until: new Date(Date.now() - 1_000) } });

      restarted = startServerProcess(
        await serverEnv(stack, { MAIL_TRANSPORT: "file", MAIL_DIR: mailDir }),
      );
      await restarted.waitForOutput("api listening", STARTUP_TIMEOUT_MS);
      expect(await jobOf(stack)).toMatchObject({
        status: "queued",
        attempts: 1,
        error: { code: "lease_expired" },
      });
      expect(restarted.output()).toContain("requeued jobs whose worker stopped");

      await jobs.updateOne(jobFilter, { $set: { run_at: new Date() } });
      await waitFor(
        async () => (await readdir(mailDir)).some((name) => name.endsWith(".json")),
        5_000,
      );
      await waitFor(async () => (await jobOf(stack)) === null, 2_000);

      restarted.signal("SIGTERM");
      expect(await restarted.exited).toBe(0);
    },
    JOURNEY_TIMEOUT_MS,
  );
});
