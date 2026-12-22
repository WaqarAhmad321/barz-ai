import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wordPronunciation } from "./analysis.js";

const TOKENS_FILE = new URL("../../../audio/app/analysis/align/tokens.py", import.meta.url);

// The audio service's accepted sounds per phone code: `"R": ("ɹ", "r", …),`.
function acceptedSounds(): Map<string, string[]> {
  const table = readFileSync(TOKENS_FILE, "utf8").split("PHONE_TOKENS")[1] ?? "";
  const rows = table.split("NASAL_TOKENS")[0]?.matchAll(/^ {4}"([A-Z]+)": \((.*)\),$/gmu) ?? [];
  return new Map(
    [...rows].map(([, code = "", sounds = ""]) => [
      code,
      [...sounds.matchAll(/"([^"]+)"/gu)].map(([, sound = ""]) => sound),
    ]),
  );
}

describe("wordPronunciation", () => {
  it("accepts every phone the audio service can report as the weakest", () => {
    const phones = acceptedSounds();
    expect(phones.get("R")).toHaveLength(11);

    for (const [code, sounds] of phones) {
      const parsed = wordPronunciation.safeParse({
        flag: true,
        weakest_code: code,
        expected_ipa: sounds,
        heard_ipa: null,
        weakest_confidence: 0.2,
        muffled: false,
      });
      expect(parsed.success, code).toBe(true);
    }
  });
});
