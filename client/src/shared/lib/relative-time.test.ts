import { describe, expect, it } from "vitest";
import { relativeAgo } from "./relative-time";

const NOW = Date.parse("2026-12-20T12:00:00.000Z");

describe("relativeAgo", () => {
  it("says just now under a minute", () => {
    expect(relativeAgo("2026-12-20T11:59:30.000Z", NOW)).toBe("just now");
  });

  it("uses the largest whole unit", () => {
    expect(relativeAgo("2026-12-20T09:00:00.000Z", NOW)).toBe("3 hours ago");
    expect(relativeAgo("2026-12-18T12:00:00.000Z", NOW)).toBe("2 days ago");
    expect(relativeAgo("2026-12-20T11:50:00.000Z", NOW)).toBe("10 minutes ago");
  });
});
