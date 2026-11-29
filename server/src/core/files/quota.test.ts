import { describe, expect, it } from "vitest";
import { MIB } from "@barz/shared";
import { wouldExceedQuota } from "./quota.js";
import { sanitizeDownloadName } from "./upload.js";

const GIB = 1024 * MIB;

describe("wouldExceedQuota", () => {
  it("refuses 110 MiB on top of 1.9 GiB of a 2 GiB quota", () => {
    expect(wouldExceedQuota(1.9 * GIB, 110 * MIB, 2 * GIB)).toBe(true);
  });

  it("allows filling the quota exactly", () => {
    expect(wouldExceedQuota(2 * GIB - MIB, MIB, 2 * GIB)).toBe(false);
    expect(wouldExceedQuota(2 * GIB - MIB, MIB + 1, 2 * GIB)).toBe(true);
  });
});

describe("sanitizeDownloadName", () => {
  it.each([
    ["../../x", "x"],
    ["C:\\\\Users\\\\me\\\\Dhoka (Master).wav", "Dhoka (Master).wav"],
    ["bad\u0000name.mp3", "badname.mp3"],
    ["...hidden.wav", "hidden.wav"],
    ["   ", null],
    [undefined, null],
  ])("turns %j into %j", (input, expected) => {
    expect(sanitizeDownloadName(input)).toBe(expected);
  });

  it("keeps at most 120 characters", () => {
    expect(sanitizeDownloadName(`${"a".repeat(200)}.wav`)?.length).toBe(120);
  });
});
