import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useBlocker } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifySuccess } from "@/shared/ui/notify";
import { Skeleton } from "@/shared/ui/skeleton";
import { profileQuery } from "../api/profile-keys";
import { useSaveProfile } from "../api/use-save-profile";
import { AvatarPicker } from "../components/avatar-picker";
import { ArtistNameField, BioField, GenreField, LanguageField } from "../components/profile-fields";
import {
  applyProfileErrors,
  formFromProfile,
  patchFromForm,
  profileForm,
  type ProfileForm,
} from "../lib/profile-form";
import type { Profile } from "@barz/shared";

function LeaveGuard({ when }: { when: boolean }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      when && currentLocation.pathname !== nextLocation.pathname,
  );
  return (
    <AlertDialog open={blocker.state === "blocked"}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            You have changes that haven&apos;t been saved.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={() => {
              blocker.reset?.();
            }}
          >
            Keep editing
          </AlertDialogCancel>
          <AlertDialogAction
            destructive
            onClick={() => {
              blocker.proceed?.();
            }}
          >
            Leave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ProfileEditor({ saved }: { saved: Profile }) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileForm),
    defaultValues: formFromProfile(saved),
  });
  const artistName = useWatch({ control, name: "artist_name" });
  const mutation = useSaveProfile();

  const submit = (values: ProfileForm) => {
    setFormError(null);
    mutation.mutate(patchFromForm(values), {
      onSuccess: (updated) => {
        reset(formFromProfile(updated));
        notifySuccess("Profile saved");
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyProfileErrors(apiError, setError)) {
          setFormError(messageForError(apiError));
        }
      },
    });
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-8"
    >
      <LeaveGuard when={isDirty} />
      <AvatarPicker artistName={artistName} />
      <ArtistNameField register={register} control={control} errors={errors} />
      <BioField register={register} control={control} errors={errors} />
      <LanguageField control={control} errors={errors} />
      <GenreField control={control} errors={errors} />
      {formError !== null && (
        <p role="alert" className="type-ui text-danger">
          {formError}
        </p>
      )}
      <div className="sticky bottom-16 z-10 -mx-4 border-t border-line bg-page px-4 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <Button type="submit" disabled={!isDirty || mutation.isPending}>
          {mutation.isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

export function ProfilePage() {
  const profile = useQuery(profileQuery);
  return (
    <div className="flex max-w-[640px] flex-col gap-8">
      <PageTitle parts={["Profile"]} />
      <h1 className="type-display">Profile</h1>
      {profile.isPending && (
        <LoadingBlock label="Loading your profile">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
        </LoadingBlock>
      )}
      {profile.isError && (
        <ErrorState
          title="We couldn't load your profile"
          detail={messageForError(toApiError(profile.error))}
          onRetry={() => void profile.refetch()}
          retrying={profile.isFetching}
        />
      )}
      {profile.isSuccess && <ProfileEditor saved={profile.data} />}
    </div>
  );
}
