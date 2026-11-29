import { afterEach, describe, expect, it } from "vitest";
import {
  clearOnboardingDraft,
  readOnboardingDraft,
  writeOnboardingDraft,
} from "./onboarding-draft";
import { EMPTY_PROFILE_FORM } from "./profile-form";

const USER = "65f1c0ffee0123456789abce";

afterEach(() => {
  window.sessionStorage.clear();
});

describe("onboarding draft", () => {
  it("starts empty on step one", () => {
    expect(readOnboardingDraft(USER)).toEqual({ step: 1, values: EMPTY_PROFILE_FORM });
  });

  it("restores what was written", () => {
    const values = { ...EMPTY_PROFILE_FORM, artist_name: "Raat", genres: ["trap" as const] };
    writeOnboardingDraft(USER, { step: 2, values });
    expect(readOnboardingDraft(USER)).toEqual({ step: 2, values });
  });

  it("keeps drafts apart per user", () => {
    writeOnboardingDraft(USER, { step: 3, values: EMPTY_PROFILE_FORM });
    expect(readOnboardingDraft("65f1c0ffee0123456789abcf").step).toBe(1);
  });

  it("falls back to empty when the stored value is damaged", () => {
    window.sessionStorage.setItem(`barz:onboarding:${USER}`, '{"step":9,"values":{}}');
    expect(readOnboardingDraft(USER).step).toBe(1);
    window.sessionStorage.setItem(`barz:onboarding:${USER}`, "not json");
    expect(readOnboardingDraft(USER).step).toBe(1);
  });

  it("clears the draft", () => {
    writeOnboardingDraft(USER, { step: 3, values: EMPTY_PROFILE_FORM });
    clearOnboardingDraft(USER);
    expect(readOnboardingDraft(USER).step).toBe(1);
  });
});
