import { describe, expect, it } from "vitest";
import { createWhatsappLink } from "../src/lib/whatsapp-link";

const GREETING = "Salam BARZ";

describe("J-LAND-15 WhatsApp us link", () => {
  it("builds the wa.me link with the encoded greeting", () => {
    expect(createWhatsappLink("923001234567", GREETING)).toBe(
      "https://wa.me/923001234567?text=Salam%20BARZ",
    );
  });

  it("normalises separators, a plus sign and a 00 prefix to digits", () => {
    const expected = "https://wa.me/923001234567?text=Salam%20BARZ";
    expect(createWhatsappLink("+92 300 1234567", GREETING)).toBe(expected);
    expect(createWhatsappLink("+92-300-123 4567", GREETING)).toBe(expected);
    expect(createWhatsappLink("00923001234567", GREETING)).toBe(expected);
  });

  it("returns no link when the number is unset, empty or not digits", () => {
    expect(createWhatsappLink(undefined, GREETING)).toBeNull();
    expect(createWhatsappLink("", GREETING)).toBeNull();
    expect(createWhatsappLink("   ", GREETING)).toBeNull();
    expect(createWhatsappLink("call-me", GREETING)).toBeNull();
    expect(createWhatsappLink("92300abc4567", GREETING)).toBeNull();
    expect(createWhatsappLink("1234", GREETING)).toBeNull();
  });
});
