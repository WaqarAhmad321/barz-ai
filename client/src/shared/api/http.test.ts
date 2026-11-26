import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api-error";
import { handleSessionEnded, http, signInPathFor } from "./http";

const UNAUTHENTICATED = {
  type: "urn:barz:problem:unauthenticated",
  title: "Unauthorized",
  status: 401,
  detail: "Sign in to continue.",
  code: "unauthenticated",
  request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
};

function answer401(config: InternalAxiosRequestConfig): Promise<never> {
  return Promise.reject(
    new AxiosError("Unauthorized", "ERR_BAD_REQUEST", config, null, {
      status: 401,
      statusText: "Unauthorized",
      data: UNAUTHENTICATED,
      headers: new AxiosHeaders(),
      config,
    }),
  );
}

function setup(pathname = "/songs/65f1c0ffee0123456789abcd", search = "?tab=history") {
  const handlers = {
    clearCache: vi.fn(),
    notify: vi.fn(),
    navigate: vi.fn(() => Promise.resolve()),
    currentLocation: () => ({ pathname, search }),
  };
  const eject = handleSessionEnded(handlers);
  return { handlers, eject };
}

let ejectHandler: (() => void) | undefined;

afterEach(() => {
  ejectHandler?.();
  ejectHandler = undefined;
});

describe("handleSessionEnded", () => {
  it("clears the cache once and sends the artist to sign-in with the return path", async () => {
    const { handlers, eject } = setup();
    ejectHandler = eject;
    const results = await Promise.allSettled([
      http.get("/songs", { adapter: answer401 }),
      http.get("/beats", { adapter: answer401 }),
    ]);
    for (const result of results) {
      expect(result.status === "rejected" && result.reason instanceof ApiError).toBe(true);
    }
    expect(handlers.clearCache).toHaveBeenCalledTimes(1);
    expect(handlers.notify).toHaveBeenCalledTimes(1);
    expect(handlers.navigate).toHaveBeenCalledExactlyOnceWith(
      "/sign-in?next=%2Fsongs%2F65f1c0ffee0123456789abcd%3Ftab%3Dhistory",
    );
  });

  it.each(["/me", "/auth/sessions"])("leaves a 401 from %s to its caller", async (path) => {
    const { handlers, eject } = setup();
    ejectHandler = eject;
    await expect(http.get(path, { adapter: answer401 })).rejects.toBeInstanceOf(ApiError);
    expect(handlers.navigate).not.toHaveBeenCalled();
    expect(handlers.clearCache).not.toHaveBeenCalled();
  });

  it("does not redirect again from the sign-in page", async () => {
    const { handlers, eject } = setup("/sign-in", "?next=%2F");
    ejectHandler = eject;
    await expect(http.get("/songs", { adapter: answer401 })).rejects.toBeInstanceOf(ApiError);
    expect(handlers.navigate).not.toHaveBeenCalled();
  });
});

describe("signInPathFor", () => {
  it("keeps the path and query as next", () => {
    expect(signInPathFor({ pathname: "/beats", search: "" })).toBe("/sign-in?next=%2Fbeats");
  });
});
