import { describe, expect, it } from "vitest";
import { lineText, multiLineText } from "../../src/contracts/text.js";

const LINE_BREAKS = [" ", " ", "\u0085"];

describe("lineText", () => {
  const schema = lineText({ max: 40 });

  it.each(LINE_BREAKS)("refuses U+%#x inside a line", (character) => {
    expect(schema.safeParse(`one${character}two`).success).toBe(false);
  });

  it("accepts a plain line", () => {
    expect(schema.safeParse("one two").success).toBe(true);
  });
});

describe("multiLineText", () => {
  const schema = multiLineText({ max: 100, max_line_breaks: 1 });

  it.each(LINE_BREAKS)("counts U+%#x as a line break", (character) => {
    expect(schema.safeParse(`a${character}b`).data).toBe("a\nb");
    expect(schema.safeParse(`a${character}b${character}c`).success).toBe(false);
  });
});
