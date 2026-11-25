import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.js";

function captureLogger() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString("utf8"));
      callback();
    },
  });
  return { logger: createLogger("info", destination), lines };
}

describe("createLogger", () => {
  it("redacts credentials at the top level and nested", () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        password: "hunter2",
        user: { email_verified: true, token: "tok_123" },
        req: { headers: { authorization: "Bearer abc", cookie: "sid=xyz" } },
        body: { auth: { new_password: "n3w", api_key: "sk-123" } },
      },
      "event",
    );
    const output = lines.join("");
    for (const secret of ["hunter2", "tok_123", "Bearer abc", "sid=xyz", "n3w", "sk-123"]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('"email_verified":true');
    expect(output).toContain('"level":"info"');
  });
});
