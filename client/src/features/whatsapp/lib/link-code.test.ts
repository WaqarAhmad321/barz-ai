import { describe, expect, it } from "vitest";
import { formatCountdown, linkCommand, secondsLeft, waMeLink } from "./link-code";

describe("link code helpers", () => {
  it("builds a wa.me link with the command typed in", () => {
    expect(linkCommand("012345")).toBe("link 012345");
    expect(waMeLink("+923009998877", "012345")).toBe(
      "https://wa.me/923009998877?text=link%20012345",
    );
  });

  it("counts down in whole seconds and never below zero", () => {
    const now = Date.parse("2026-12-21T10:00:00.000Z");
    expect(secondsLeft("2026-12-21T10:10:00.000Z", now)).toBe(600);
    expect(secondsLeft("2026-12-21T10:00:00.400Z", now)).toBe(1);
    expect(secondsLeft("2026-12-21T09:59:00.000Z", now)).toBe(0);
  });

  it("formats minutes and seconds", () => {
    expect(formatCountdown(600)).toBe("10:00");
    expect(formatCountdown(59)).toBe("0:59");
    expect(formatCountdown(0)).toBe("0:00");
  });
});
