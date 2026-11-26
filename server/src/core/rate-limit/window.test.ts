import { describe, expect, it } from "vitest";
import { isAtLimit, isOverLimit, secondsUntilReset } from "./window.js";

const now = new Date("2026-11-26T10:00:00.000Z");
const inAMinute = new Date("2026-11-26T10:01:00.000Z");

describe("rate-limit window maths", () => {
  it("rounds the wait up to whole seconds, at least one", () => {
    expect(secondsUntilReset(inAMinute, now)).toBe(60);
    expect(secondsUntilReset(new Date("2026-11-26T10:00:00.200Z"), now)).toBe(1);
    expect(secondsUntilReset(new Date("2026-11-26T09:59:00.000Z"), now)).toBe(1);
  });

  it("is at the limit only inside a live window", () => {
    expect(isAtLimit({ hits: 5, expires_at: inAMinute }, 5, now)).toBe(true);
    expect(isAtLimit({ hits: 4, expires_at: inAMinute }, 5, now)).toBe(false);
    expect(isAtLimit({ hits: 9, expires_at: now }, 5, now)).toBe(false);
    expect(isAtLimit(null, 5, now)).toBe(false);
  });

  it("is over the limit after the N+1th hit", () => {
    expect(isOverLimit({ hits: 5, expires_at: inAMinute }, 5)).toBe(false);
    expect(isOverLimit({ hits: 6, expires_at: inAMinute }, 5)).toBe(true);
  });
});
