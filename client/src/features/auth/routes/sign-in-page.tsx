import { zodResolver } from "@hookform/resolvers/zod";
import { signInRequest, type SignInRequest } from "@barz/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { safeNextPath } from "@/shared/session/safe-next-path";
import { handleSignedIn } from "@/shared/session/sign-out";
import { Button } from "@/shared/ui/button";
import { signIn } from "../api/auth-api";
import { AuthFrame } from "../components/auth-frame";
import { FormAlert, FormNotice } from "../components/form-alert";
import { PasswordField, TextField } from "../components/text-field";
import { NOTICE_TEXT, noticeFrom } from "../lib/notice";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";

const INVALID_CREDENTIALS = "invalid_credentials";
const INVALID_CREDENTIALS_MESSAGE = "Email or password is incorrect";

export function SignInPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = noticeFrom(location.state);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<SignInRequest>({
    resolver: zodResolver(signInRequest),
    defaultValues: { email: "", password: "" },
  });

  const mutation = useMutation({
    mutationFn: signIn,
    meta: { errorsShownInline: true },
  });

  const submit = (values: SignInRequest) => {
    setFormError(null);
    mutation.mutate(values, {
      onSuccess: (user) => {
        handleSignedIn(queryClient, user);
        const next = new URLSearchParams(location.search).get("next");
        void navigate(safeNextPath(next, window.location.origin), { replace: true });
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (apiError.code === INVALID_CREDENTIALS) {
          setFormError(INVALID_CREDENTIALS_MESSAGE);
          setFocus("password");
          return;
        }
        if (!applyFieldErrors(apiError, setError, ["email", "password"])) {
          setFormError(authErrorMessage(apiError));
        }
      },
    });
  };

  return (
    <AuthFrame>
      <PageTitle parts={["Sign in"]} />
      <h1 className="type-display">Log in</h1>
      {notice !== null && <FormNotice message={NOTICE_TEXT[notice]} />}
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
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <Button type="submit" disabled={mutation.isPending} className="mt-2">
          {mutation.isPending ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <div className="flex flex-col gap-2 type-body text-ink-soft">
        <Link to="/forgot-password" className="min-h-6 underline underline-offset-4">
          Forgot password?
        </Link>
        <p>
          New here?{" "}
          <Link to="/sign-up" className="text-ink underline underline-offset-4">
            Create an account
          </Link>
        </p>
        <Link to="/credits" className="min-h-6 type-label underline underline-offset-4">
          Credits
        </Link>
      </div>
    </AuthFrame>
  );
}
