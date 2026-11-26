import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { ApiError, toApiError } from "./api-error";

function axiosErrorWith(status: number, data: unknown): AxiosError {
  const config = { headers: new AxiosHeaders() };
  const response: AxiosResponse = { status, statusText: "", data, headers: {}, config };
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
}

describe("toApiError", () => {
  it("reads a problem+json body into a typed error", () => {
    const error = toApiError(
      axiosErrorWith(400, {
        type: "urn:barz:problem:validation_failed",
        title: "Bad Request",
        status: 400,
        detail: "The request has invalid fields. Fix them and try again.",
        code: "validation_failed",
        request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
        errors: { email: ["Invalid email address"] },
      }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: "validation_failed", isClientError: true });
    expect(error.fieldErrors).toEqual({ email: ["Invalid email address"] });
  });

  it("flags a response that is not problem+json", () => {
    const error = toApiError(axiosErrorWith(502, "<html>Bad Gateway</html>"));
    expect(error).toMatchObject({ status: 502, code: "unexpected_response" });
  });

  it("reports a request that got no response as a network error", () => {
    const error = toApiError(new AxiosError("Network Error", "ERR_NETWORK"));
    expect(error).toMatchObject({ status: 0, code: "network_error", isNetworkError: true });
  });
});
