import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/api-error";
import {
  applyProfileErrors,
  avatarErrorMessage,
  EMPTY_PROFILE_FORM,
  patchFromForm,
  profileForm,
} from "./profile-form";

function problem(fieldErrors: Record<string, string[]>, code?: string) {
  return new ApiError({
    kind: "http",
    status: 400,
    title: "Problem",
    detail: "Detail",
    code,
    fieldErrors,
  });
}

describe("profileForm", () => {
  const valid = { ...EMPTY_PROFILE_FORM, artist_name: "  Raat   Ka Raja " };

  it("normalises the artist name", () => {
    const parsed = profileForm.parse(valid);
    expect(parsed.artist_name).toBe("Raat Ka Raja");
  });

  it("requires an artist name", () => {
    expect(profileForm.safeParse(EMPTY_PROFILE_FORM).success).toBe(false);
  });

  it("counts custom entries toward the genre total", () => {
    const result = profileForm.safeParse({
      ...valid,
      genres: ["trap", "drill", "lofi", "rnb", "pop_rap", "grime"],
      custom_genres: ["qawwali trap", "sufi drill", "desi soul"],
    });
    expect(result.success).toBe(false);
  });

  it("sends every field in the patch", () => {
    expect(patchFromForm(profileForm.parse(valid))).toEqual({
      artist_name: "Raat Ka Raja",
      bio: "",
      genres: [],
      custom_genres: [],
      languages: ["roman_urdu", "english"],
      custom_languages: [],
    });
  });
});

describe("applyProfileErrors", () => {
  it("maps indexed server keys onto their field", () => {
    const setError = vi.fn();
    const applied = applyProfileErrors(
      problem({ "genres.0": ["Unknown genre."], bio: ["Too long."] }),
      setError,
    );
    expect(applied).toBe(true);
    expect(setError).toHaveBeenCalledWith(
      "genres",
      { type: "server", message: "Unknown genre." },
      { shouldFocus: true },
    );
    expect(setError).toHaveBeenCalledWith(
      "bio",
      { type: "server", message: "Too long." },
      { shouldFocus: false },
    );
  });

  it("ignores keys that aren't form fields", () => {
    const setError = vi.fn();
    expect(applyProfileErrors(problem({ unknown: ["x"] }), setError)).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });
});

describe("avatarErrorMessage", () => {
  it("words each picture problem", () => {
    expect(avatarErrorMessage(problem({}, "image_too_small"))).toBe(
      "Use a picture at least 128 × 128 pixels",
    );
    expect(avatarErrorMessage(problem({}, "quota_exceeded"))).toBe("Your storage is full");
  });

  it("leaves other problems to the general message", () => {
    expect(avatarErrorMessage(problem({}, "rate_limited"))).toBeNull();
    expect(avatarErrorMessage(problem({}))).toBeNull();
  });
});
