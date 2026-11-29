import { describe, expect, it } from "vitest";
import { assertStorageKey, isStorageKey, newStorageKey } from "./keys.js";

describe("storage keys", () => {
  it("makes <kind>/<h2>/<h32>.<ext> keys from 128 random bits", () => {
    const key = newStorageKey("take", "webm");
    expect(key).toMatch(/^take\/([0-9a-f]{2})\/\1[0-9a-f]{30}\.webm$/);
    expect(newStorageKey("take", "webm")).not.toBe(key);
    expect(isStorageKey(key)).toBe(true);
  });

  it.each([
    "../etc/passwd",
    "take/3f/../../x.webm",
    "take/aa/3fa9c2c2c2c2c2c2c2c2c2c2c2c2c2c2.webm",
    "video/3f/3fa9c2c2c2c2c2c2c2c2c2c2c2c2c2c2.webm",
    "take/3f/3fa9c2c2c2c2c2c2c2c2c2c2c2c2c2c2.WEBM",
    "/take/3f/3fa9c2c2c2c2c2c2c2c2c2c2c2c2c2c2.webm",
    "take/3f/3fa9c2c2c2c2c2c2c2c2c2c2c2c2c2c2.toolongext",
  ])("rejects %j", (key) => {
    expect(isStorageKey(key)).toBe(false);
    expect(() => {
      assertStorageKey(key);
    }).toThrow("key pattern");
  });

  it("refuses an extension outside the key alphabet", () => {
    expect(() => newStorageKey("beat", "../wav")).toThrow("key pattern");
  });
});
