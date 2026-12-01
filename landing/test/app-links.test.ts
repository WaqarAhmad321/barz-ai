import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppLinks, readAppUrl } from "../src/lib/app-links";

const APP = "https://studio.example.com";

describe("J-LAND-14 app URL required", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("throws when NEXT_PUBLIC_APP_URL is unset or empty", () => {
    expect(() => createAppLinks(undefined)).toThrow(/NEXT_PUBLIC_APP_URL is not set/);
    expect(() => createAppLinks("")).toThrow(/NEXT_PUBLIC_APP_URL is not set/);
  });

  it("throws when the module loads without the variable", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    await expect(import("../src/lib/app-links")).rejects.toThrow(/NEXT_PUBLIC_APP_URL/);
  });

  it("rejects values that are not absolute http(s) URLs", () => {
    expect(() => readAppUrl("studio.example.com")).toThrow(/not a valid URL/);
    expect(() => readAppUrl("ftp://studio.example.com")).toThrow(/http or https/);
  });

  it("builds every hand-off in the spec's table", () => {
    const links = createAppLinks(APP);
    const bars = "Gira tha jab, koi na bana mera yaar\nAaj wohi log kehte, bhai tu toh hai star";
    expect(links.signUp).toBe(`${APP}/sign-up`);
    expect(links.signIn).toBe(`${APP}/sign-in`);
    expect(links.handOff({ service: "write", bars })).toBe(
      `${APP}/sign-up?service=write&bars=${encode(bars)}`,
    );
    expect(links.handOff({ service: "record", bpm: 92, bars })).toBe(
      `${APP}/sign-up?service=record&bpm=92&bars=${encode(bars)}`,
    );
    expect(links.handOff({ service: "mix", bars })).toBe(`${APP}/sign-up?service=mix`);
  });

  it("sends only the listed params, and drops an out-of-range BPM or empty bars", () => {
    const links = createAppLinks(APP);
    expect(links.handOff({ service: "write", bars: "  \n " })).toBe(`${APP}/sign-up?service=write`);
    expect(links.handOff({ service: "write", bpm: 92, bars: "a" })).toBe(
      `${APP}/sign-up?service=write&bars=a`,
    );
    expect(links.handOff({ service: "record", bpm: 300, bars: "a" })).toBe(
      `${APP}/sign-up?service=record&bars=a`,
    );
    expect(links.handOff({ service: "record", bpm: 59.5 })).toBe(`${APP}/sign-up?service=record`);
  });

  it("keeps a path on the app URL", () => {
    const links = createAppLinks("https://example.com/studio/");
    expect(links.signUp).toBe("https://example.com/studio/sign-up");
  });

  it("caps bars at 4 bars and 400 characters with \\n line breaks", () => {
    const links = createAppLinks(APP);
    const pasted = Array.from(
      { length: 6 },
      (_, index) => `${String(index)}${"x".repeat(119)}`,
    ).join("\r\n");
    const sent = new URL(links.handOff({ service: "write", bars: pasted })).searchParams.get(
      "bars",
    );
    expect(sent?.split("\n")).toHaveLength(4);
    expect(sent?.length).toBeLessThanOrEqual(400);
    expect(sent).not.toContain("\r");
  });
});

function encode(value: string): string {
  return new URLSearchParams({ value }).toString().slice("value=".length);
}
