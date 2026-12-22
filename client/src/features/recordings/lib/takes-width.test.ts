import { describe, expect, it } from "vitest";
import { clampTakesWidth, MAX_TAKES_PX, MIN_TAKES_PX } from "./takes-width";

describe("clampTakesWidth", () => {
  it("keeps the column between its narrowest and widest, on whole pixels", () => {
    expect(clampTakesWidth(100)).toBe(MIN_TAKES_PX);
    expect(clampTakesWidth(5000)).toBe(MAX_TAKES_PX);
    expect(clampTakesWidth(400.4)).toBe(400);
  });
});
