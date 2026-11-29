import { zodResolver } from "@hookform/resolvers/zod";
import { passwordResetRequest, type PasswordResetRequest } from "@barz/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { Button } from "@/shared/ui/button";
import { requestPasswordReset } from "../api/auth-api";
import { AuthFrame } from "../components/auth-frame";
import { FormAlert } from "../components/form-alert";
import { TextField } from "../components/text-field";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";

export function ForgotPasswordPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PasswordResetRequest>({
    resolver: zodResolver(passwordResetRequest),
    defaultValues: { email: "" },
  });
  const mutation = useMutation({
    mutationFn: requestPasswordReset,
    meta: { errorsShownInline: true },
  });

  const submit = (values: PasswordResetRequest) => {
    setFormError(null);
    mutation.mutate(values, {
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyFieldErrors(apiError, setError, ["email"])) {
          setFormError(authErrorMessage(apiError));
        }
      },
    });
  };

  return (
    <AuthFrame>
      <PageTitle parts={["Forgot password"]} />
      <h1 className="type-display">Forgot your password?</h1>
      {mutation.isSuccess ? (
        <>
          <p role="status" className="type-body text-ink-soft">
            If an account exists for that email, a reset link is on its way. It works for 30
            minutes.
          </p>
          <Button asChild variant="secondary">
            <Link to="/sign-in">Back to log in</Link>
          </Button>
        </>
      ) : (
        <>
          <p className="type-body text-ink-soft">
            Enter your email and we&apos;ll send you a link to set a new password.
          </p>
          <form
            noValidate
            onSubmit={(event) => void handleSubmit(submit)(event)}
            className="flex flex-col gap-4"
          >
            <FormAlert message={formError} />
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...register("email")}
            />
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Sending…" : "Send reset link"}
            </Button>
          </form>
          <Link to="/sign-in" className="type-body text-ink-soft underline underline-offset-4">
            Back to log in
          </Link>
        </>
      )}
    </AuthFrame>
  );
}
