import { describe, expect, it } from "vitest";
import { backoffMs, isLeaseExpired, leaseUntil, nextDailyRun, nextScheduledRun } from "./timing.js";

describe("backoffMs", () => {
  it("doubles from 15 s and caps at 10 minutes", () => {
    const middle = () => 0.5;
    expect(backoffMs(1, middle)).toBe(15_000);
    expect(backoffMs(2, middle)).toBe(30_000);
    expect(backoffMs(3, middle)).toBe(60_000);
    expect(backoffMs(10, middle)).toBe(600_000);
  });

  it("applies jitter between 0.8 and 1.2", () => {
    expect(backoffMs(1, () => 0)).toBe(12_000);
    expect(backoffMs(1, () => 1)).toBe(18_000);
    expect(backoffMs(20, () => 1)).toBe(720_000);
  });
});

describe("lease maths", () => {
  const now = new Date("2026-11-26T10:00:00.000Z");

  it("leases for 60 s by default", () => {
    expect(leaseUntil(now).toISOString()).toBe("2026-11-26T10:01:00.000Z");
  });

  it("treats a lease as expired only once its time has passed", () => {
    expect(isLeaseExpired(new Date("2026-11-26T10:00:01.000Z"), now)).toBe(false);
    expect(isLeaseExpired(now, now)).toBe(false);
    expect(isLeaseExpired(new Date("2026-11-26T09:59:59.999Z"), now)).toBe(true);
    expect(isLeaseExpired(null, now)).toBe(true);
  });
});

describe("nextDailyRun", () => {
  it("runs at 03:00 Asia/Karachi (UTC+5), later the same day or the next", () => {
    expect(
      nextDailyRun(new Date("2026-11-26T10:00:00.000Z"), "03:00", "Asia/Karachi").toISOString(),
    ).toBe("2026-11-26T22:00:00.000Z");
    expect(
      nextDailyRun(new Date("2026-11-26T21:00:00.000Z"), "03:00", "Asia/Karachi").toISOString(),
    ).toBe("2026-11-26T22:00:00.000Z");
    expect(
      nextDailyRun(new Date("2026-11-26T22:00:00.000Z"), "03:00", "Asia/Karachi").toISOString(),
    ).toBe("2026-11-27T22:00:00.000Z");
  });

  it("follows daylight saving time in zones that have it", () => {
    expect(
      nextDailyRun(new Date("2026-07-01T12:00:00.000Z"), "03:00", "Europe/London").toISOString(),
    ).toBe("2026-07-02T02:00:00.000Z");
    expect(
      nextDailyRun(new Date("2026-12-01T12:00:00.000Z"), "03:00", "Europe/London").toISOString(),
    ).toBe("2026-12-02T03:00:00.000Z");
  });

  it("rejects a malformed time", () => {
    expect(() => nextDailyRun(new Date(), "3am", "Asia/Karachi")).toThrow("HH:MM");
  });
});

describe("nextScheduledRun", () => {
  it("adds every_ms to the start of the run that ended", () => {
    const started = new Date("2026-11-26T10:00:00.000Z");
    expect(nextScheduledRun({ every_ms: 3_600_000 }, started).toISOString()).toBe(
      "2026-11-26T11:00:00.000Z",
    );
  });
});
