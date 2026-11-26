import { describe, expect, it } from "vitest";
import { z } from "zod";
import { problemDetails } from "@barz/shared";
import {
  ConflictError,
  NotFoundError,
  RateLimitedError,
  ServiceUnavailableError,
} from "./errors.js";
import { toProblem } from "./problem.js";

const REQUEST_ID = "req-unit-0001";

describe("toProblem", () => {
  it("turns Zod issues into 400 validation_failed with field paths and _root", () => {
    const schema = z
      .object({ email: z.email(), genres: z.array(z.string().min(2)) })
      .refine((value) => value.genres.length > 0, "Pick at least one genre.");
    const result = schema.safeParse({ email: "nope", genres: ["ok", "x"] });
    expect(result.success).toBe(false);
    const problem = toProblem(result.error, REQUEST_ID);
    expect(problem.status).toBe(400);
    expect(problemDetails.parse(problem.body)).toMatchObject({
      type: "urn:barz:problem:validation_failed",
      code: "validation_failed",
      request_id: REQUEST_ID,
    });
    expect(Object.keys(problem.body.errors ?? {}).sort()).toEqual(["email", "genres.1"]);

    const formLevel = toProblem(
      schema.safeParse({ email: "a@b.co", genres: [] }).error,
      REQUEST_ID,
    );
    expect(formLevel.body.errors).toEqual({ _root: ["Pick at least one genre."] });
  });

  it("keeps the code, status, headers and extensions of a typed error", () => {
    expect(toProblem(new NotFoundError(), REQUEST_ID)).toMatchObject({
      status: 404,
      body: { type: "urn:barz:problem:not_found", title: "Not Found", code: "not_found" },
    });
    expect(toProblem(new RateLimitedError(2.2), REQUEST_ID).headers).toEqual({
      "Retry-After": "3",
    });
    const conflict = toProblem(
      new ConflictError("revision_conflict", "Someone saved a newer draft.", {
        extensions: { current: { revision: 8 }, code: "spoofed" },
      }),
      REQUEST_ID,
    );
    expect(conflict).toMatchObject({
      status: 409,
      body: { code: "revision_conflict", current: { revision: 8 } },
    });
  });

  it("maps body-reading failures to their catalogue codes", () => {
    const bodyError = (type: string, status: number) =>
      Object.assign(new Error(type), { type, status, expose: true });
    expect(toProblem(bodyError("entity.parse.failed", 400), REQUEST_ID).body.code).toBe(
      "invalid_json",
    );
    expect(toProblem(bodyError("entity.too.large", 413), REQUEST_ID).body.code).toBe(
      "payload_too_large",
    );
    expect(toProblem(bodyError("charset.unsupported", 415), REQUEST_ID).body.code).toBe(
      "unsupported_media_type",
    );
    expect(toProblem(bodyError("encoding.unsupported", 415), REQUEST_ID).body.code).toBe(
      "unsupported_media_type",
    );
  });

  it("hides an unexpected error behind 500 internal_error with the request id", () => {
    const problem = toProblem(new Error("connection string mongodb://user:pw@host"), REQUEST_ID);
    expect(problem.status).toBe(500);
    expect(problem.body).toMatchObject({ code: "internal_error", request_id: REQUEST_ID });
    expect(JSON.stringify(problem.body)).not.toContain("mongodb://");
  });

  it("carries a 503 code with its status", () => {
    expect(
      toProblem(new ServiceUnavailableError("not_ready", "Restarting."), REQUEST_ID).status,
    ).toBe(503);
  });
});
