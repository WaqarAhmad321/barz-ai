import { describe, expect, it } from "vitest";
import { takeSettling } from "./take-settling";

describe("takeSettling", () => {
  it("waits for a take that is processing or being analysed", () => {
    expect(takeSettling({ status: "processing", analysis_status: "pending" })).toBe(true);
    expect(takeSettling({ status: "ready", analysis_status: "pending" })).toBe(true);
    expect(takeSettling({ status: "ready", analysis_status: "running" })).toBe(true);
  });

  it("never waits for a take that is done or can't be analysed", () => {
    expect(takeSettling({ status: "ready", analysis_status: "ready" })).toBe(false);
    expect(takeSettling({ status: "ready", analysis_status: "failed" })).toBe(false);
    expect(takeSettling({ status: "failed", analysis_status: "pending" })).toBe(false);
  });
});
