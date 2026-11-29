import { describe, expect, it } from "vitest";
import { GENRES, LANGUAGES } from "@barz/shared";
import { listIdFor, mergeCustomEntries, resolveProfilePatch } from "./profile.patch.js";

const EMPTY = { genres: [], custom_genres: [], languages: [], custom_languages: [] };

describe("custom entries", () => {
  it("maps entries that name a list entry, ignoring case, spaces and hyphens", () => {
    expect(listIdFor("Boom-Bap", GENRES)).toBe("boom_bap");
    expect(listIdFor("R&B", GENRES)).toBe("rnb");
    expect(listIdFor("lofi", GENRES)).toBe("lofi");
    expect(listIdFor("Roman Urdu", LANGUAGES)).toBe("roman_urdu");
    expect(listIdFor("Urdu script", LANGUAGES)).toBe("urdu");
    expect(listIdFor("Pashto", LANGUAGES)).toBeNull();
  });

  it("drops repeats case-insensitively, keeping the first spelling", () => {
    expect(
      mergeCustomEntries(["trap"], ["Qawwali", "QAWWALI", "trap", "Boom bap"], GENRES),
    ).toEqual({
      ids: ["trap", "boom_bap"],
      custom: ["Qawwali"],
    });
  });
});

describe("merge patch", () => {
  it("sets only sent fields, empties bio and lists on null", () => {
    expect(resolveProfilePatch(EMPTY, { bio: null })).toEqual({ set: { bio: "" }, errors: {} });
    expect(resolveProfilePatch({ ...EMPTY, genres: ["drill"] }, { genres: null }).set).toEqual({
      genres: [],
      custom_genres: [],
    });
    expect(resolveProfilePatch(EMPTY, { artist_name: "Faris" }).set).toEqual({
      artist_name: "Faris",
    });
  });

  it("checks totals with custom entries included", () => {
    const changes = resolveProfilePatch(
      { ...EMPTY, genres: ["trap", "drill", "grime", "rnb", "lofi", "conscious"] },
      { custom_genres: ["Qawwali", "Ghazal", "Baila"] },
    );
    expect(changes.errors.genres).toBeDefined();
    const languages = resolveProfilePatch(
      { ...EMPTY, languages: ["roman_urdu", "english", "punjabi", "urdu"] },
      { custom_languages: ["Pashto", "Sindhi"] },
    );
    expect(languages.errors).toEqual({});
  });
});
