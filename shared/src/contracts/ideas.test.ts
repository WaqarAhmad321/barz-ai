import { describe, expect, it } from "vitest";
import { ideaLink } from "./ideas.js";

describe("ideaLink", () => {
  it("accepts an https link", () => {
    expect(ideaLink.safeParse("https://youtu.be/abc?t=4").success).toBe(true);
  });

  it("rejects other schemes and text that is not a link", () => {
    for (const value of ["http://example.com", "javascript:alert(1)", "not a link", ""]) {
      expect(ideaLink.safeParse(value).success).toBe(false);
    }
  });
});
