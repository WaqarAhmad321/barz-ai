import { zodResolver } from "@hookform/resolvers/zod";
import { passwordChange, PASSWORD_MIN_LENGTH, type PasswordChange } from "@barz/shared";
import { useMutation } from "@tanstack/react-query";
import { CircleCheck, CircleAlert } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { useSession } from "@/shared/session/session-query";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { changePassword } from "../api/auth-api";
import { DeleteAccountDialog } from "../components/delete-account-dialog";
import { FormAlert } from "../components/form-alert";
import { PasswordField } from "../components/text-field";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";

function ChangePasswordForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<PasswordChange>({
    resolver: zodResolver(passwordChange),
    defaultValues: { current_password: "", new_password: "" },
  });
  const mutation = useMutation({
    mutationFn: changePassword,
    meta: { errorsShownInline: true },
  });

  const submit = (values: PasswordChange) => {
    setFormError(null);
    setChanged(false);
    mutation.mutate(values, {
      onSuccess: () => {
        reset();
        setChanged(true);
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyFieldErrors(apiError, setError, ["current_password", "new_password"])) {
          setFormError(authErrorMessage(apiError));
        }
      },
    });
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex max-w-sm flex-col gap-4"
    >
      <FormAlert message={formError} />
      <PasswordField
        label="Current password"
        autoComplete="current-password"
        error={errors.current_password?.message}
        {...register("current_password")}
      />
      <PasswordField
        label="New password"
        autoComplete="new-password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
        error={errors.new_password?.message}
        {...register("new_password")}
      />
      <p role="status" className="type-label text-success">
        {changed ? "Password changed. Other devices were signed out." : ""}
      </p>
      <Button type="submit" className="self-start" disabled={mutation.isPending}>
        {mutation.isPending ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}

export function AccountSettingsPage() {
  const user = useSession();
  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <PageTitle parts={["Account", "Settings"]} />
      <header className="flex flex-col gap-2">
        <h1 className="type-display">Account</h1>
      </header>

      <section aria-labelledby="account-email" className="flex flex-col gap-3">
        <h2 id="account-email" className="type-heading">
          Email
        </h2>
        {user !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="type-body break-all">{user.email}</p>
            <Badge variant={user.email_verified ? "success" : "warning"}>
              {user.email_verified ? (
                <CircleCheck aria-hidden strokeWidth={1.75} />
              ) : (
                <CircleAlert aria-hidden strokeWidth={1.75} />
              )}
              {user.email_verified ? "Verified" : "Not verified"}
            </Badge>
          </div>
        )}
      </section>

      <section
        aria-labelledby="account-password"
        className="flex flex-col gap-4 border-t border-line pt-8"
      >
        <h2 id="account-password" className="type-heading">
          Change password
        </h2>
        <ChangePasswordForm />
      </section>

      <section
        aria-labelledby="account-danger"
        className="flex flex-col gap-3 border-t border-line pt-8"
      >
        <h2 id="account-danger" className="type-heading">
          Delete account
        </h2>
        <p className="type-body text-ink-soft">
          Permanently removes your songs, lyrics, beats, takes, mixes, AI history and profile.
        </p>
        {user !== null && (
          <div>
            <DeleteAccountDialog userId={user.id} />
          </div>
        )}
      </section>
    </div>
  );
}
