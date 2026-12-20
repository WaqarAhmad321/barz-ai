import { describe, expect, it } from "vitest";
import { maskPhone, normalisePhone } from "./phone.js";

describe("normalisePhone", () => {
  it.each([
    ["923001234567", "+923001234567"],
    ["+92 300 1234567", "+923001234567"],
    ["+92-300-123-4567", "+923001234567"],
    ["0300 1234567", "+923001234567"],
    ["0092 300 1234567", "+923001234567"],
    ["923001234567@c.us", "+923001234567"],
    ["923001234567:12@s.whatsapp.net", "+923001234567"],
    ["(+1) 415 555 0100", "+14155550100"],
  ])("reads %j as %s", (raw, e164) => {
    expect(normalisePhone(raw)).toBe(e164);
  });

  it.each([
    "120363025555555555@g.us",
    "203614123456789@lid",
    "status@broadcast",
    "abc",
    "",
    "+0123456789",
    "+92300",
    "+9230012345678901234",
    "92300+1234567",
  ])("refuses %j", (raw) => {
    expect(normalisePhone(raw)).toBeNull();
  });
});

describe("maskPhone", () => {
  it("keeps the country code and the last four digits", () => {
    expect(maskPhone("+923001234567")).toBe("+92••••••4567");
    expect(maskPhone("+14155550100")).toBe("+1••••••0100");
    expect(maskPhone("+971501234567")).toBe("+971•••••4567");
  });

  it("never shows more than the code and four digits on a short number", () => {
    expect(maskPhone("+9230012345")).toBe("+92••••2345");
  });
});
