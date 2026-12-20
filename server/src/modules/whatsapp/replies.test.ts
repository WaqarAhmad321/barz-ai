import { WHATSAPP_REPLY_MAX } from "@barz/shared";
import { describe, expect, it } from "vitest";
import { appLinks, fitMessage, leadForward, REPLIES } from "./replies.js";

const links = appLinks("https://app.barz.example");

describe("replies", () => {
  it("fit one WhatsApp message", () => {
    const songs = Array.from({ length: 8 }, () => ({ title: "t".repeat(200), status: "writing" }));
    const ideas = Array.from({ length: 8 }, () => ({ text: "i".repeat(2000) }));
    const texts = [
      REPLIES.stranger(links),
      REPLIES.linked,
      REPLIES.codeFailed,
      REPLIES.unknown,
      REPLIES.help,
      REPLIES.ideaSaved(500, links),
      REPLIES.songs(songs, true, links),
      REPLIES.ideas(ideas, true, links),
    ];
    for (const text of texts) {
      expect(Array.from(text).length).toBeLessThanOrEqual(WHATSAPP_REPLY_MAX);
    }
  });

  it("cut long text by code points and mark the cut", () => {
    const cut = fitMessage("🎤".repeat(1200));
    expect(Array.from(cut)).toHaveLength(WHATSAPP_REPLY_MAX);
    expect(cut.endsWith("…")).toBe(true);
    expect(fitMessage("short")).toBe("short");
  });

  it("forward a lead with the full number, and mark attachments without their names", () => {
    expect(leadForward("+923001234567", "salam", false)).toBe("BARZ lead +923001234567:\nsalam");
    expect(leadForward("+923001234567", "", true)).toBe("BARZ lead +923001234567:\n[attachment]");
    expect(Array.from(leadForward("+923001234567", "x".repeat(5000), false))).toHaveLength(1000);
  });
});
