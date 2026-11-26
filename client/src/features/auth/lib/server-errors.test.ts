import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/api-error";
import { applyFieldErrors, authErrorMessage, waitPhrase } from "./server-errors";

function httpError(status: number, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) {
  return new ApiError({
    kind: "http",
    status,
    title: "Problem",
    detail: "Detail from the server.",
    ...extra,
  });
}

describe("waitPhrase", () => {
  it.each([
    [null, "a minute"],
    [0, "a minute"],
    [1, "1 second"],
    [45, "45 seconds"],
    [60, "1 minute"],
    [61, "2 minutes"],
    [900, "15 minutes"],
  ])("turns %s seconds into %s", (seconds, phrase) => {
    expect(waitPhrase(seconds)).toBe(phrase);
  });
});

describe("authErrorMessage", () => {
  it("names the wait on a rate limit", () => {
    const error = httpError(429, { retryAfterSeconds: 120 });
    expect(authErrorMessage(error)).toBe("Too many tries. Wait 2 minutes and try again.");
  });

  it("uses the server's detail for other problems", () => {
    const error = httpError(400, {
      code: "validation_failed",
      problem: {
        type: "x",
        title: "t",
        status: 400,
        detail: "Detail from the server.",
        code: "validation_failed",
        request_id: "r",
      },
    });
    expect(authErrorMessage(error)).toBe("Detail from the server.");
  });
});

describe("applyFieldErrors", () => {
  it("sets the first message of each known field and focuses the first", () => {
    const setError = vi.fn();
    const error = httpError(400, {
      fieldErrors: { password: ["Too common.", "Other."], unknown: ["x"], email: ["Bad."] },
    });
    const applied = applyFieldErrors(error, setError, ["email", "password"]);
    expect(applied).toBe(true);
    expect(setError).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenCalledWith(
      "email",
      { type: "server", message: "Bad." },
      { shouldFocus: true },
    );
    expect(setError).toHaveBeenCalledWith(
      "password",
      { type: "server", message: "Too common." },
      { shouldFocus: false },
    );
  });

  it("reports nothing applied when the problem has no field errors", () => {
    const setError = vi.fn();
    expect(applyFieldErrors(httpError(401), setError, ["email"])).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });
});
