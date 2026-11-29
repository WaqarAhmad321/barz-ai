import { z } from "zod";
import { readStored, removeStored, writeStored } from "@/shared/storage/device-storage";
import { EMPTY_PROFILE_FORM, profileForm, type ProfileForm } from "./profile-form";

const DRAFT_KEY_PREFIX = "barz:onboarding:";
const STEP_COUNT = 3;

export const onboardingStep = z.number().int().min(1).max(STEP_COUNT);
export const ONBOARDING_STEP_COUNT = STEP_COUNT;

const draftShape = z.object({
  step: onboardingStep,
  values: z.object({
    artist_name: z.string(),
    bio: z.string(),
    genres: profileForm.shape.genres,
    custom_genres: z.array(z.string()),
    languages: profileForm.shape.languages,
    custom_languages: z.array(z.string()),
  }),
});

const storedDraft = z
  .string()
  .transform((raw, context) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed;
    } catch {
      context.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(draftShape);

export interface OnboardingDraft {
  readonly step: number;
  readonly values: ProfileForm;
}

const EMPTY_DRAFT: OnboardingDraft = { step: 1, values: EMPTY_PROFILE_FORM };

function keyFor(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export function readOnboardingDraft(userId: string): OnboardingDraft {
  return readStored("session", keyFor(userId), storedDraft) ?? EMPTY_DRAFT;
}

export function writeOnboardingDraft(userId: string, draft: OnboardingDraft): void {
  writeStored("session", keyFor(userId), JSON.stringify(draft));
}

export function clearOnboardingDraft(userId: string): void {
  removeStored("session", keyFor(userId));
}
