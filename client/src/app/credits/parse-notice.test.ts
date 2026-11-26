import { describe, expect, it } from "vitest";
import fallback from "./notice-fallback.md?raw";
import { parseNotice } from "./parse-notice";

const REQUIRED_SOURCES = [
  ["CMU Pronouncing Dictionary", "BSD-2-Clause"],
  ["FrequencyWords en_50k", "CC BY-SA 4.0"],
  ["Dakshina", "CC BY-SA 4.0"],
  ["RUWV-NSR", "CC BY 4.0"],
  ["UCI Roman Urdu Data Set", "CC BY 4.0"],
  ["BARZ AI Roman Urdu lexicon", "CC BY-SA 4.0"],
] as const;

describe("parseNotice", () => {
  it("lists every shipped data source with its licence", () => {
    const notice = parseNotice(fallback);
    expect(notice.sources.map((source) => [source.title, source.licence])).toEqual(
      REQUIRED_SOURCES,
    );
    expect(notice.intro).toHaveLength(1);
  });

  it("keeps the CMU notice text verbatim", () => {
    const cmu = parseNotice(fallback).sources[0];
    expect(cmu?.notice).toContain(
      "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.",
    );
    expect(cmu?.notice).toContain(
      "1. Redistributions of source code must retain the above copyright",
    );
    expect(cmu?.source_url).toBe("https://github.com/cmusphinx/cmudict");
  });

  it("refuses a source without a licence link", () => {
    expect(() => parseNotice("## Thing\n\n- Licence: MIT\n")).toThrow();
  });
});
