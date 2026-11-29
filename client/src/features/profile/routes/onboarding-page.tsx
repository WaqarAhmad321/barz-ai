import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useNavigate } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import { clearLandingIntent, readLandingIntent } from "@/shared/session/landing-intent";
import { useSession } from "@/shared/session/session-query";
import { Button } from "@/shared/ui/button";
import { notifyError } from "@/shared/ui/notify";
import { useSaveProfile } from "../api/use-save-profile";
import { AvatarPicker } from "../components/avatar-picker";
import { ArtistNameField, BioField, GenreField, LanguageField } from "../components/profile-fields";
import { createFirstSong } from "../lib/first-song";
import {
  clearOnboardingDraft,
  ONBOARDING_STEP_COUNT,
  readOnboardingDraft,
  writeOnboardingDraft,
} from "../lib/onboarding-draft";
import {
  applyProfileErrors,
  patchFromForm,
  profileForm,
  type ProfileForm,
  type ProfileFormField,
} from "../lib/profile-form";

const STEP_FIELDS: Record<number, readonly ProfileFormField[]> = {
  1: ["artist_name"],
  2: ["languages", "custom_languages", "genres", "custom_genres"],
  3: ["bio"],
};
const STEP_TITLES: Record<number, string> = {
  1: "What should we call you?",
  2: "How do you write?",
  3: "Picture and bio",
};
const FIRST_STEP = 1;
const STEP_NUMBERS = Array.from({ length: ONBOARDING_STEP_COUNT }, (_, index) => index + 1);

async function landOnFirstSong(): Promise<string> {
  const intent = readLandingIntent();
  if (intent === null) {
    return "/";
  }
  try {
    const target = await createFirstSong(intent);
    clearLandingIntent();
    return target;
  } catch (error) {
    notifyError(toApiError(error));
    return "/";
  }
}

export function OnboardingPage() {
  const user = useSession();
  const userId = user?.id ?? "";
  return <OnboardingWizard key={userId} userId={userId} />;
}

function OnboardingWizard({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [initial] = useState(() => readOnboardingDraft(userId));
  const [step, setStep] = useState(initial.step);
  const [formError, setFormError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    trigger,
    getValues,
    formState: { errors },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileForm),
    defaultValues: initial.values,
  });
  const artistName = useWatch({ control, name: "artist_name" });
  const saveProfile = useSaveProfile();

  const watched = useWatch({ control });

  useEffect(() => {
    writeOnboardingDraft(userId, { step, values: getValues() });
  }, [userId, step, watched, getValues]);

  const goTo = (target: number): void => {
    setStep(target);
    setFormError(null);
    window.requestAnimationFrame(() => {
      headingRef.current?.focus();
    });
  };

  const next = (): void => {
    void trigger(STEP_FIELDS[step] ?? []).then((valid) => {
      if (valid) {
        goTo(step + 1);
      }
    });
  };

  const finish = (values: ProfileForm, includeBio: boolean) => {
    setFormError(null);
    const { bio, ...withoutBio } = patchFromForm(values);
    saveProfile.mutate(includeBio ? { ...withoutBio, bio } : withoutBio, {
      onSuccess: () => {
        setFinishing(true);
        clearOnboardingDraft(userId);
        void landOnFirstSong().then((target) => {
          void navigate(target, { replace: true });
        });
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyProfileErrors(apiError, setError)) {
          setFormError(messageForError(apiError));
          return;
        }
        const failing = Object.keys(apiError.fieldErrors).map((key) => key.split(".")[0]);
        goTo(failing.includes("artist_name") ? 1 : failing.includes("bio") ? 3 : 2);
      },
    });
  };

  const onSubmit = (values: ProfileForm) => {
    if (step < ONBOARDING_STEP_COUNT) {
      next();
      return;
    }
    finish(values, true);
  };

  const skipBioAndPicture = () => {
    void handleSubmit((values) => {
      finish(values, false);
    })();
  };

  const busy = saveProfile.isPending || finishing;

  return (
    <div className="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
      <PageTitle parts={[`Step ${step} of ${ONBOARDING_STEP_COUNT}`, "Welcome"]} />
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="flex w-full max-w-[520px] flex-col gap-8 rounded-lg border border-line bg-surface p-6 sm:p-8"
      >
        <div className="flex flex-col gap-2">
          <p className="type-label" aria-live="polite">
            Step {step} of {ONBOARDING_STEP_COUNT}
          </p>
          <div
            role="progressbar"
            aria-label="Onboarding progress"
            aria-valuemin={FIRST_STEP}
            aria-valuemax={ONBOARDING_STEP_COUNT}
            aria-valuenow={step}
            aria-valuetext={`Step ${step} of ${ONBOARDING_STEP_COUNT}`}
            className="flex gap-1"
          >
            {STEP_NUMBERS.map((number) => (
              <span
                key={number}
                className={cn(
                  "h-1 flex-1 rounded-full",
                  number <= step ? "bg-primary" : "bg-raised",
                )}
              />
            ))}
          </div>
        </div>

        <h1 ref={headingRef} tabIndex={-1} className="type-display outline-none">
          {STEP_TITLES[step]}
        </h1>

        <div hidden={step !== 1} className="flex flex-col gap-6">
          <ArtistNameField register={register} control={control} errors={errors} />
        </div>
        <div hidden={step !== 2} className="flex flex-col gap-8">
          <p className="type-body text-ink-soft">
            The co-writer uses this to match your mix of languages and your style.
          </p>
          <LanguageField control={control} errors={errors} />
          <GenreField control={control} errors={errors} />
        </div>
        <div hidden={step !== 3} className="flex flex-col gap-6">
          <AvatarPicker artistName={artistName} />
          <BioField register={register} control={control} errors={errors} />
        </div>

        {formError !== null && (
          <p role="alert" className="type-ui text-danger">
            {formError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {step > FIRST_STEP ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                goTo(step - 1);
              }}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          {step < ONBOARDING_STEP_COUNT ? (
            <Button disabled={step === 1 && artistName.trim() === ""} onClick={next}>
              Continue
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={skipBioAndPicture}>
                Skip
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Finishing…" : "Finish"}
              </Button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
