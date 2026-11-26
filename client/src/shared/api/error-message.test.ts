import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { retryAfterSecondsFrom, toApiError } from "./api-error";
import { messageForError } from "./error-message";

function httpError(
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
): AxiosError {
  const config = { headers: new AxiosHeaders() };
  const response: AxiosResponse = { status, statusText: "", data, headers, config };
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
}

const rateLimited = {
  type: "urn:barz:problem:rate_limited",
  title: "Too Many Requests",
  status: 429,
  detail: "Too many tries.",
  code: "rate_limited",
  request_id: "r1",
};

describe("toApiError kinds", () => {
  it("tells timeouts, cancels and network failures apart", () => {
    expect(toApiError(new AxiosError("timeout", "ECONNABORTED"))).toMatchObject({
      kind: "timeout",
    });
    expect(toApiError(new CanceledError())).toMatchObject({ kind: "cancelled" });
    expect(toApiError(new AxiosError("Network Error", "ERR_NETWORK"))).toMatchObject({
      kind: "network",
    });
  });

  it("reads Retry-After in seconds or as a date", () => {
    expect(retryAfterSecondsFrom("12", 0)).toBe(12);
    expect(retryAfterSecondsFrom(new Date(30_000).toUTCString(), 0)).toBe(30);
    expect(retryAfterSecondsFrom(undefined, 0)).toBeNull();
    expect(toApiError(httpError(429, rateLimited, { "retry-after": "7" }))).toMatchObject({
      retryAfterSeconds: 7,
      problem: { code: "rate_limited" },
    });
  });
});

describe("messageForError", () => {
  it("uses the spec's words for each kind", () => {
    expect(messageForError(toApiError(new AxiosError("Network Error", "ERR_NETWORK")))).toBe(
      "Can't reach BARZ AI. Check your connection.",
    );
    expect(messageForError(toApiError(new AxiosError("timeout", "ECONNABORTED")))).toBe(
      "That took too long. Try again.",
    );
    expect(messageForError(toApiError(httpError(429, rateLimited, { "retry-after": "7" })))).toBe(
      "Slow down a little, try again in 7 seconds.",
    );
    expect(messageForError(toApiError(httpError(502, "<html>Bad Gateway</html>")))).toBe(
      "Something went wrong on our side. Try again.",
    );
  });

  it("shows the server's detail for a client error", () => {
    const notFound = {
      ...rateLimited,
      status: 404,
      code: "not_found",
      title: "Not Found",
      detail: "That song isn't in your studio.",
    };
    expect(messageForError(toApiError(httpError(404, notFound)))).toBe(
      "That song isn't in your studio.",
    );
  });
});
