import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next-path";

const ORIGIN = "http://localhost:5173";

describe("safeNextPath", () => {
  it.each([
    ["/beats", "/beats"],
    ["/songs/1/history?x=1#bar-3", "/songs/1/history?x=1#bar-3"],
    ["/./beats", "/beats"],
    ["/songs/../beats", "/beats"],
  ])("keeps the same-origin path %s as %s", (next, expected) => {
    expect(safeNextPath(next, ORIGIN)).toBe(expected);
  });

  it.each([
    [null],
    [""],
    ["beats"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["https://evil.example"],
    ["javascript:alert(1)"],
    ["/\t/evil.example"],
    ["/a\\b"],
    ["/..//evil.example"],
    ["/..//evil.example/"],
    ["/%2e%2e//evil.example"],
    ["/%2E%2E//evil.example"],
    ["/.//evil.example"],
    ["/%2e//evil.example"],
    ["/a/../..//evil.example"],
    ["/../\\evil.example"],
    ["/%5Cevil.example"],
    ["/%5C%5Cevil.example"],
    ["/%5c/evil.example"],
    ["/%2F%2Fevil.example"],
    ["/..//%2Fevil.example"],
  ])("sends %s home", (next) => {
    expect(safeNextPath(next, ORIGIN)).toBe("/");
  });
});
