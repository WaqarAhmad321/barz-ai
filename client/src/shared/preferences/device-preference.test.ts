import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createDevicePreference } from "./device-preference";

const choice = z.enum(["on", "off"]);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createDevicePreference", () => {
  it("reads the stored value, persists changes and notifies", () => {
    window.localStorage.setItem("barz:test", "off");
    const preference = createDevicePreference("barz:test", choice, "on");
    expect(preference.get()).toBe("off");
    const listener = vi.fn();
    const stop = preference.subscribe(listener);
    preference.set("on");
    expect(window.localStorage.getItem("barz:test")).toBe("on");
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  it("picks up a change made in another tab", () => {
    const preference = createDevicePreference("barz:test", choice, "on");
    const listener = vi.fn();
    preference.subscribe(listener);
    window.localStorage.setItem("barz:test", "off");
    window.dispatchEvent(new StorageEvent("storage", { key: "barz:test" }));
    expect(preference.get()).toBe("off");
    expect(listener).toHaveBeenCalledOnce();
  });

  it("falls back to the default when storage is blocked or holds garbage", () => {
    window.localStorage.setItem("barz:test", "maybe");
    expect(createDevicePreference("barz:test", choice, "on").get()).toBe("on");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const blocked = createDevicePreference("barz:test", choice, "on");
    expect(blocked.get()).toBe("on");
    blocked.set("off");
    expect(blocked.get()).toBe("off");
  });
});
