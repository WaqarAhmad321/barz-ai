import { describe, expect, it } from "vitest";
import { hashLinkCode, isWellFormedCode, newLinkCode, parseLinkCommand } from "./link-code.js";

const KEY = "k".repeat(32);

describe("link codes", () => {
  it("makes 6-digit codes, zero-padded", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(newLinkCode()).toMatch(/^\d{6}$/);
    }
  });

  it("hashes with the key, so the same code under another key differs", () => {
    expect(hashLinkCode("123456", KEY)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashLinkCode("123456", KEY)).toBe(hashLinkCode("123456", KEY));
    expect(hashLinkCode("123456", KEY)).not.toBe(hashLinkCode("123457", KEY));
    expect(hashLinkCode("123456", KEY)).not.toBe(hashLinkCode("123456", "j".repeat(32)));
  });

  it.each([
    ["link 123456", "123456"],
    ["LINK 123 456", "123456"],
    ["  Link 123-456  ", "123456"],
    ["link 12345", "12345"],
  ])("reads %j as code %s", (text, code) => {
    expect(parseLinkCommand(text)).toBe(code);
  });

  it.each(["link", "link me", "linked 123456", "please link 123456", "link 123456 now", ""])(
    "does not read %j as a link command",
    (text) => {
      expect(parseLinkCommand(text)).toBeNull();
    },
  );

  it("only takes six digits as a well-formed code", () => {
    expect(isWellFormedCode("123456")).toBe(true);
    expect(isWellFormedCode("12345")).toBe(false);
    expect(isWellFormedCode("1234567")).toBe(false);
  });
});
