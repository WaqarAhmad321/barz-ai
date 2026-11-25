import { describe, expect, it } from "vitest";
import { z } from "zod";
import { NotFoundError, RateLimitedError, toProblem } from "./errors.js";

describe("toProblem", () => {
  it("turns Zod issues into a 400 with field paths", () => {
    const schema = z.object({
      email: z.email(),
      sections: z.array(z.object({ title: z.string() })),
    });
    const result = schema.safeParse({ email: "nope", sections: [{ title: 1 }] });
    expect(result.success).toBe(false);
    const problem = toProblem(result.error);
    expect(problem.status).toBe(400);
    expect(problem.body.code).toBe("validation_failed");
    expect(Object.keys(problem.body.errors ?? {}).sort()).toEqual(["email", "sections.0.title"]);
  });

  it("keeps the status, code and headers of a typed error", () => {
    expect(toProblem(new NotFoundError())).toMatchObject({
      status: 404,
      body: { type: "about:blank", title: "Not Found", status: 404 },
    });
    expect(toProblem(new RateLimitedError(2.2)).headers).toEqual({ "Retry-After": "3" });
  });

  it("hides the message of an unexpected error behind a generic 500", () => {
    const problem = toProblem(new Error("connection string mongodb://user:pw@host"));
    expect(problem.status).toBe(500);
    expect(JSON.stringify(problem.body)).not.toContain("mongodb://");
  });
});
