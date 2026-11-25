import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  PAGE_LIMIT_DEFAULT,
  objectId,
  pageOf,
  paginationQuery,
  problemDetails,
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
  it("parses a validation problem with field errors", () => {
    const problem = problemDetails.parse({
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      detail: "The request has invalid fields.",
      errors: { email: ["Invalid email address"] },
    });
    expect(problem.errors).toEqual({ email: ["Invalid email address"] });
  });

  it("rejects a non-error status", () => {
    expect(
      problemDetails.safeParse({ type: "about:blank", title: "OK", status: 200 }).success,
    ).toBe(false);
  });
});
