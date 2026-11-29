import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { shouldRetryQuery } from "./query-client";

function httpError(status: number): AxiosError {
  const config = { headers: new AxiosHeaders() };
  const response: AxiosResponse = { status, statusText: "", data: "", headers: {}, config };
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
}

describe("query retries", () => {
  it("retries network, timeout and 5xx at most twice, never 4xx", () => {
    const network = new AxiosError("Network Error", "ERR_NETWORK");
    expect(shouldRetryQuery(0, network)).toBe(true);
    expect(shouldRetryQuery(1, network)).toBe(true);
    expect(shouldRetryQuery(2, network)).toBe(false);
    expect(shouldRetryQuery(0, new AxiosError("timeout", "ECONNABORTED"))).toBe(true);
    expect(shouldRetryQuery(0, httpError(503))).toBe(true);
    expect(shouldRetryQuery(0, httpError(404))).toBe(false);
    expect(shouldRetryQuery(0, httpError(429))).toBe(false);
  });
});
