import { describe, expect, it } from "vitest";
import {
  LANDING_INTENT_KEY,
  clearLandingIntent,
  parseLandingIntent,
  readLandingIntent,
  storeLandingIntent,
  withoutLandingParams,
} from "./landing-intent";

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe("parseLandingIntent", () => {
  it("keeps valid values and turns escaped line breaks into bars", () => {
    expect(parseLandingIntent(params("service=record&bars=a%5Cnb&bpm=92"))).toEqual({
      service: "record",
      bars: "a\nb",
      bpm: 92,
    });
  });

  it("drops each invalid value on its own", () => {
    expect(parseLandingIntent(params("service=record&bars=a%5Cnb&bpm=300"))).toEqual({
      service: "record",
      bars: "a\nb",
    });
    expect(parseLandingIntent(params("service=dance&bpm=59"))).toBeNull();
    expect(parseLandingIntent(params("bpm=92.5"))).toBeNull();
    expect(parseLandingIntent(params("bpm=200"))).toEqual({ bpm: 200 });
  });

  it("enforces four lines and 400 characters of bars", () => {
    expect(parseLandingIntent(params(`bars=${encodeURIComponent("1\n2\n3\n4")}`))).toEqual({
      bars: "1\n2\n3\n4",
    });
    expect(parseLandingIntent(params(`bars=${encodeURIComponent("1\n2\n3\n4\n5")}`))).toBeNull();
    expect(parseLandingIntent(params(`bars=${"a".repeat(401)}`))).toBeNull();
    expect(parseLandingIntent(params("bars=%20%20"))).toBeNull();
  });
});

describe("withoutLandingParams", () => {
  it("removes only the landing values", () => {
    expect(withoutLandingParams(new URL("http://x/sign-up?service=write&bars=a&bpm=90"))).toBe(
      "/sign-up",
    );
    expect(withoutLandingParams(new URL("http://x/sign-up?next=%2Fbeats&bpm=90"))).toBe(
      "/sign-up?next=%2Fbeats",
    );
    expect(withoutLandingParams(new URL("http://x/sign-up"))).toBeNull();
  });
});

describe("landing intent storage", () => {
  it("round-trips through sessionStorage and ignores a tampered copy", () => {
    storeLandingIntent({ service: "mix", bpm: 120 });
    expect(readLandingIntent()).toEqual({ service: "mix", bpm: 120 });
    window.sessionStorage.setItem(LANDING_INTENT_KEY, '{"bpm": 999}');
    expect(readLandingIntent()).toBeNull();
    window.sessionStorage.setItem(LANDING_INTENT_KEY, "not json");
    expect(readLandingIntent()).toBeNull();
    clearLandingIntent();
    expect(window.sessionStorage.getItem(LANDING_INTENT_KEY)).toBeNull();
  });
});
