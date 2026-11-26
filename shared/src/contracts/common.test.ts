import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  PAGE_LIMIT_DEFAULT,
  objectId,
  pageOf,
  paginationQuery,
  PROBLEM_CODES,
  PROBLEM_STATUS,
  problemDetails,
  problemType,
  timestamp,
} from "./common.js";

describe("objectId", () => {
  it("accepts a 24-character hex id in either case", () => {
    expect(objectId.safeParse("65f1c0ffee0123456789abcd").success).toBe(true);
    expect(objectId.safeParse("65F1C0FFEE0123456789ABCD").success).toBe(true);
  });

  it.each(["", "65f1c0ffee0123456789abc", "65f1c0ffee0123456789abcde", "zzf1c0ffee0123456789abcd"])(
    "rejects %j",
    (value) => {
      expect(objectId.safeParse(value).success).toBe(false);
    },
  );
});

describe("timestamp", () => {
  it("accepts UTC and rejects offsets or dates without time", () => {
    expect(timestamp.safeParse("2026-11-26T10:15:00.000Z").success).toBe(true);
    expect(timestamp.safeParse("2026-11-26T10:15:00+05:00").success).toBe(false);
    expect(timestamp.safeParse("2026-11-26").success).toBe(false);
  });
});

describe("paginationQuery", () => {
  it("defaults the limit and leaves the cursor out", () => {
    expect(paginationQuery.parse({})).toEqual({ limit: PAGE_LIMIT_DEFAULT });
  });

  it("coerces a query-string limit", () => {
    expect(paginationQuery.parse({ limit: "50", cursor: "abc_-1" })).toEqual({
      limit: 50,
      cursor: "abc_-1",
    });
  });

  it.each([
    { limit: "0" },
    { limit: "101" },
    { limit: "2.5" },
    { limit: "ten" },
    { limit: ["1", "2"] },
  ])("rejects limit %j", (query) => {
    expect(paginationQuery.safeParse(query).success).toBe(false);
  });

  it("rejects a cursor with characters outside base64url", () => {
    expect(paginationQuery.safeParse({ cursor: "a b" }).success).toBe(false);
  });

  it("rejects unknown parameters, also once extended", () => {
    expect(paginationQuery.safeParse({ page: "2" }).success).toBe(false);
    expect(paginationQuery.extend({ kind: z.string() }).safeParse({ page: "2" }).success).toBe(
      false,
    );
  });
});

describe("pageOf", () => {
  it("parses items with a null next_cursor on the last page", () => {
    const page = pageOf(z.object({ id: objectId }));
    expect(page.parse({ items: [{ id: "65f1c0ffee0123456789abcd" }], next_cursor: null })).toEqual({
      items: [{ id: "65f1c0ffee0123456789abcd" }],
      next_cursor: null,
    });
  });
});

describe("problemDetails", () => {
  const validation = {
    type: "urn:barz:problem:validation_failed",
    title: "Bad Request",
    status: 400,
    detail: "The request has invalid fields.",
    code: "validation_failed",
    request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
    errors: { email: ["Invalid email address"], _root: ["Pick at least one genre."] },
  };

  it("parses a validation problem with field and form-level errors", () => {
    expect(problemDetails.parse(validation).errors).toEqual(validation.errors);
  });

  it("keeps the extension fields a code carries", () => {
    const conflict = problemDetails.parse({
      ...validation,
      type: problemType("revision_conflict"),
      title: "Conflict",
      status: 409,
      code: "revision_conflict",
      errors: undefined,
      current: { revision: 7 },
    });
    expect(conflict).toMatchObject({ code: "revision_conflict", current: { revision: 7 } });
  });

  it.each(["code", "request_id", "detail"])("requires %s", (field) => {
    expect(problemDetails.safeParse({ ...validation, [field]: undefined }).success).toBe(false);
  });

  it("rejects a code outside the catalogue and a non-error status", () => {
    expect(problemDetails.safeParse({ ...validation, code: "origin_not_allowed" }).success).toBe(
      false,
    );
    expect(problemDetails.safeParse({ ...validation, status: 200 }).success).toBe(false);
  });
});

describe("the problem code catalogue", () => {
  it("gives every code a 4xx or 5xx status and a urn type", () => {
    expect(PROBLEM_CODES.length).toBeGreaterThan(60);
    for (const code of PROBLEM_CODES) {
      expect(PROBLEM_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(problemType(code)).toBe(`urn:barz:problem:${code}`);
    }
  });
});
