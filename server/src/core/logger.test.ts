import { Writable } from "node:stream";
import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { createLogger, truncatedIp } from "./logger.js";

function captureLogger() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString("utf8"));
      callback();
    },
  });
  return { logger: createLogger("info", destination), output: () => lines.join("") };
}

class MongoServerError extends Error {
  readonly code = 11000;
  readonly keyPattern = { email: 1 };
  readonly keyValue = { email: "artist@example.com" };
  readonly errorResponse = { errmsg: 'E11000 dup key: { email: "artist@example.com" }' };
}

describe("createLogger", () => {
  it("redacts credentials at the top level and nested", () => {
    const { logger, output } = captureLogger();
    logger.info(
      {
        password: "hunter2",
        user: { email_verified: true, token: "tok_123" },
        req: {
          headers: {
            authorization: "Bearer abc",
            cookie: "sid=xyz",
            "x-audio-token": "incoming-audio-token",
          },
        },
        outgoing: { headers: { "x-audio-token": "outgoing-audio-token" } },
        body: { auth: { new_password: "n3w", api_key: "sk-123" } },
      },
      "event",
    );
    for (const secret of [
      "hunter2",
      "tok_123",
      "Bearer abc",
      "sid=xyz",
      "incoming-audio-token",
      "outgoing-audio-token",
      "n3w",
      "sk-123",
    ]) {
      expect(output()).not.toContain(secret);
    }
    expect(output()).toContain('"email_verified":true');
    expect(output()).toContain('"level":"info"');
  });

  it("drops the document values a MongoDB error carries, also inside a cause", () => {
    const { logger, output } = captureLogger();
    const wrapped = new Error("could not create the account", {
      cause: new MongoServerError("E11000"),
    });
    logger.error(
      {
        err: new MongoServerError(
          'E11000 duplicate key error collection: barz.users index: email_1 dup key: { email: "artist@example.com" }',
        ),
      },
      "insert failed",
    );
    logger.error({ err: wrapped }, "sign-up failed");
    expect(output()).not.toContain("artist@example.com");
    expect(output()).toContain('"keyPattern":{"email":1}');
    expect(output()).toContain("E11000 duplicate key error collection: barz.users index: email_1");
  });

  it("keeps bulk-write documents and their error messages out of the log", () => {
    const { logger, output } = captureLogger();
    const bulk = Object.assign(new Error('E11000 dup key: { email: "artist@example.com" }'), {
      name: "MongoBulkWriteError",
      code: 11000,
      writeErrors: [
        {
          err: {
            errmsg: 'E11000 dup key: { email: "artist@example.com" }',
            op: { email: "artist@example.com", password_hash: "$argon2id$v=19$secret" },
          },
        },
      ],
    });
    logger.error({ err: bulk }, "bulk insert failed");
    expect(output()).not.toContain("artist@example.com");
    expect(output()).not.toContain("argon2id");
    expect(output()).toContain('"code":11000');
  });

  it("keeps the value a Mongoose validator saw out of the log", () => {
    const { logger, output } = captureLogger();
    const validation = new mongoose.Error.ValidationError();
    validation.addError(
      "email",
      new mongoose.Error.ValidatorError({
        message: "Path `email` (`artist@example.com`) is invalid.",
        path: "email",
        value: "artist@example.com",
      }),
    );
    logger.error({ err: validation }, "save failed");
    expect(output()).not.toContain("artist@example.com");
    expect(output()).toContain("ValidationError");
  });
});

describe("truncatedIp", () => {
  it("keeps the /24 of IPv4, also when mapped into IPv6, and the /48 of IPv6", () => {
    expect(truncatedIp("203.0.113.77")).toBe("203.0.113.0/24");
    expect(truncatedIp("::ffff:203.0.113.77")).toBe("203.0.113.0/24");
    expect(truncatedIp("2001:db8:abcd:12:1:2:3:4")).toBe("2001:db8:abcd::/48");
    expect(truncatedIp(undefined)).toBeNull();
    expect(truncatedIp("not-an-ip")).toBeNull();
  });
});
