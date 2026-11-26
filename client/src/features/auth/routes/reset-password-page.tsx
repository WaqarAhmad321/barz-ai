import { zodResolver } from "@hookform/resolvers/zod";
import { newPassword, PASSWORD_MIN_LENGTH } from "@barz/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { Button } from "@/shared/ui/button";
import { resetPassword } from "../api/auth-api";
import { AuthFrame } from "../components/auth-frame";
import { FormAlert } from "../components/form-alert";
import { PasswordField } from "../components/text-field";
import { readFragmentToken } from "../lib/fragment-token";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";

const TOKEN_INVALID = "token_invalid";

const resetForm = z
  .object({ new_password: newPassword, confirm_password: z.string() })
  .refine((values) => values.new_password === values.confirm_password, {
    path: ["confirm_password"],
    error: "Passwords don't match.",
  });
type ResetForm = z.infer<typeof resetForm>;

function InvalidLink() {
  return (
    <>
      <h1 className="type-display">This link has expired or was already used</h1>
      <p className="type-body text-ink-soft">
        Reset links work once and expire after 30 minutes. Ask for a new one.
      </p>
      <Button asChild>
        <Link to="/forgot-password">Get a new link</Link>
      </Button>
    </>
  );
}

function ResetForm({ token, onInvalid }: { token: string; onInvalid: () => void }) {
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetForm>({
    resolver: zodResolver(resetForm),
    defaultValues: { new_password: "", confirm_password: "" },
  });
  const mutation = useMutation({
    mutationFn: resetPassword,
    meta: { errorsShownInline: true },
  });

  const submit = (values: ResetForm) => {
    setFormError(null);
    mutation.mutate(
      { token, new_password: values.new_password },
      {
        onSuccess: () => {
          void navigate("/sign-in", { replace: true, state: { notice: "password_changed" } });
        },
        onError: (error) => {
          const apiError = toApiError(error);
          if (apiError.code === TOKEN_INVALID) {
            onInvalid();
            return;
          }
          if (!applyFieldErrors(apiError, setError, ["new_password"])) {
            setFormError(authErrorMessage(apiError));
          }
        },
      },
    );
  };

  return (
    <>
      <h1 className="type-display">Set a new password</h1>
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(submit)(event)}
        className="flex flex-col gap-4"
      >
        <FormAlert message={formError} />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
          error={errors.new_password?.message}
          {...register("new_password")}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          error={errors.confirm_password?.message}
          {...register("confirm_password")}
        />
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving…" : "Change password"}
        </Button>
      </form>
    </>
  );
}

export function ResetPasswordPage() {
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const fragmentToken = readFragmentToken(hash);
  const [token, setToken] = useState(fragmentToken);
  const [invalid, setInvalid] = useState(false);

  if (fragmentToken !== null && fragmentToken !== token) {
    setToken(fragmentToken);
    setInvalid(false);
  }

  useEffect(() => {
    if (hash !== "") {
      void navigate({ pathname, search }, { replace: true });
    }
  }, [hash, pathname, search, navigate]);

  return (
    <AuthFrame>
      <PageTitle parts={["Reset password"]} />
      {token === null || invalid ? (
        <InvalidLink />
      ) : (
        <ResetForm
          key={token}
          token={token}
          onInvalid={() => {
            setInvalid(true);
          }}
        />
      )}
    </AuthFrame>
  );
}
