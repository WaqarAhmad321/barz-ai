import { describe, expect, it } from "vitest";
import { decideAccess, type AccountState } from "./access";
import { safeNextPath } from "./safe-next-path";

const ORIGIN = "http://localhost:5173";
const here = { pathname: "/songs/65f1c0ffee0123456789abcd/history", search: "?x=1" };
const ready: AccountState = { email_verified: true, onboarding_completed: true };
const unverified: AccountState = { email_verified: false, onboarding_completed: false };
const notOnboarded: AccountState = { email_verified: true, onboarding_completed: false };

describe("decideAccess", () => {
  it("sends a signed-out artist to sign-in with the full path as next", () => {
    expect(decideAccess("app", null, here, ORIGIN)).toEqual({
      kind: "redirect",
      to: "/sign-in?next=%2Fsongs%2F65f1c0ffee0123456789abcd%2Fhistory%3Fx%3D1",
    });
    expect(
      decideAccess("onboarding", null, { pathname: "/onboarding", search: "" }, ORIGIN),
    ).toEqual({
      kind: "redirect",
      to: "/sign-in?next=%2Fonboarding",
    });
  });

  it("sends an unverified artist to verify-email from app and onboarding routes", () => {
    expect(decideAccess("app", unverified, here, ORIGIN)).toEqual({
      kind: "redirect",
      to: "/verify-email",
    });
    expect(decideAccess("onboarding", unverified, here, ORIGIN)).toEqual({
      kind: "redirect",
      to: "/verify-email",
    });
  });

  it("keeps onboarding reachable only until it is completed", () => {
    expect(decideAccess("app", notOnboarded, here, ORIGIN)).toEqual({
      kind: "redirect",
      to: "/onboarding",
    });
    expect(decideAccess("onboarding", notOnboarded, here, ORIGIN)).toEqual({ kind: "allow" });
    expect(decideAccess("onboarding", ready, here, ORIGIN)).toEqual({ kind: "redirect", to: "/" });
    expect(decideAccess("app", ready, here, ORIGIN)).toEqual({ kind: "allow" });
  });

  it("sends a signed-in artist away from guest pages to a safe next", () => {
    expect(decideAccess("guest", null, { pathname: "/sign-in", search: "" }, ORIGIN)).toEqual({
      kind: "allow",
    });
    expect(
      decideAccess("guest", ready, { pathname: "/sign-in", search: "?next=/beats" }, ORIGIN),
    ).toEqual({
      kind: "redirect",
      to: "/beats",
    });
    expect(
      decideAccess(
        "guest",
        ready,
        { pathname: "/sign-in", search: "?next=//evil.example" },
        ORIGIN,
      ),
    ).toEqual({ kind: "redirect", to: "/" });
  });

  it("lets everyone through public routes", () => {
    expect(decideAccess("public", null, here, ORIGIN)).toEqual({ kind: "allow" });
    expect(decideAccess("public", unverified, here, ORIGIN)).toEqual({ kind: "allow" });
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/beats", "/beats"],
    ["/songs/1/history?x=1#bar-3", "/songs/1/history?x=1#bar-3"],
    [null, "/"],
    ["", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["https://evil.example", "/"],
    ["javascript:alert(1)", "/"],
    ["beats", "/"],
    ["/\t/evil.example", "/"],
    ["/a\\b", "/"],
  ])("%s → %s", (next, expected) => {
    expect(safeNextPath(next, ORIGIN)).toBe(expected);
  });
});
