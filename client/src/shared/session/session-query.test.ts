import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from "axios";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "@/shared/api/api-error";
import { http } from "@/shared/api/http";
import { fetchSession } from "./session-query";

const originalAdapter = http.defaults.adapter;

function answer(status: number, data: unknown): AxiosAdapter {
  return (config: InternalAxiosRequestConfig) => {
    const response = { status, statusText: "", data, headers: new AxiosHeaders(), config };
    if (status < 400) {
      return Promise.resolve(response);
    }
    return Promise.reject(new AxiosError("failed", "ERR_BAD_RESPONSE", config, null, response));
  };
}

function problem(status: number, code: string) {
  return {
    type: `urn:barz:problem:${code}`,
    title: "Problem",
    status,
    detail: "Something happened.",
    code,
    request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
  };
}

const user = {
  id: "65f1c0ffee0123456789abcd",
  email: "artist@example.com",
  email_verified: true,
  created_at: "2026-11-26T10:15:00.000Z",
  profile: { artist_name: "Talha", avatar_url: null, onboarding_completed: true },
};

afterEach(() => {
  if (originalAdapter === undefined) {
    delete http.defaults.adapter;
  } else {
    http.defaults.adapter = originalAdapter;
  }
});

describe("fetchSession", () => {
  it("returns the signed-in account parsed by its schema", async () => {
    http.defaults.adapter = answer(200, user);
    await expect(fetchSession()).resolves.toMatchObject({ id: user.id, email_verified: true });
  });

  it("maps 401 to signed out", async () => {
    http.defaults.adapter = answer(401, problem(401, "unauthenticated"));
    await expect(fetchSession()).resolves.toBeNull();
  });

  it("keeps a server failure an error so an outage never looks like a sign-out", async () => {
    http.defaults.adapter = answer(503, problem(503, "service_unavailable"));
    await expect(fetchSession()).rejects.toMatchObject({ kind: "http", status: 503 });
  });

  it("keeps a network failure an error", async () => {
    http.defaults.adapter = (config) =>
      Promise.reject(new AxiosError("Network Error", "ERR_NETWORK", config));
    await expect(fetchSession()).rejects.toMatchObject({ kind: "network" });
  });

  it("reports a response that breaks the contract", async () => {
    http.defaults.adapter = answer(200, { id: 42 });
    const failure = await fetchSession().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ kind: "contract" });
  });
});
