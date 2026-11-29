import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_MIN_LENGTH, signUpRequest, type SignUpRequest } from "@barz/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { readLandingIntent } from "@/shared/session/landing-intent";
import { handleSignedIn } from "@/shared/session/sign-out";
import { Button } from "@/shared/ui/button";
import { signIn, signUp } from "../api/auth-api";
import { AuthFrame } from "../components/auth-frame";
import { FormAlert } from "../components/form-alert";
import { PasswordField, TextField } from "../components/text-field";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";

const INVALID_CREDENTIALS = "invalid_credentials";

async function signUpThenSignIn(credentials: SignUpRequest) {
  await signUp(credentials);
  try {
    return await signIn(credentials);
  } catch (error) {
    const apiError = toApiError(error);
    if (apiError.code === INVALID_CREDENTIALS) {
      return null;
    }
    throw apiError;
  }
}

function barLines(): readonly string[] | null {
  const bars = readLandingIntent()?.bars;
  return bars === undefined ? null : bars.split("\n");
}

function CheckYourEmail({ email }: { email: string }) {
  return (
    <>
      <h1 className="type-display">Check your email</h1>
      <p className="type-body text-ink-soft">
        We&apos;ve sent a message to <strong className="text-ink">{email}</strong>. Open the link in
        it to verify your address, then sign in.
      </p>
      <Button asChild>
        <Link to="/sign-in">Log in</Link>
      </Button>
    </>
  );
}

export function SignUpPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [lines] = useState(barLines);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<SignUpRequest>({
    resolver: zodResolver(signUpRequest),
    defaultValues: { email: "", password: "" },
  });

  const mutation = useMutation({
    mutationFn: signUpThenSignIn,
    meta: { errorsShownInline: true },
  });

  const submit = (values: SignUpRequest) => {
    setFormError(null);
    mutation.mutate(values, {
      onSuccess: (user) => {
        if (user === null) {
          setPendingEmail(values.email);
          return;
        }
        handleSignedIn(queryClient, user);
        void navigate("/verify-email", { replace: true });
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyFieldErrors(apiError, setError, ["email", "password"])) {
          setFormError(authErrorMessage(apiError));
        }
      },
    });
  };

  return (
    <AuthFrame bars={lines === null ? null : { lines }}>
      <PageTitle parts={["Create your account"]} />
      {pendingEmail !== null ? (
        <CheckYourEmail email={pendingEmail} />
      ) : (
        <>
          <h1 className="type-display">Create your account</h1>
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
              autoComplete="new-password"
              hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
              error={errors.password?.message}
              {...register("password")}
            />
            <Button type="submit" disabled={mutation.isPending} className="mt-2">
              {mutation.isPending ? "Creating account…" : "Create account"}
            </Button>
          </form>
          <p className="type-body text-ink-soft">
            Already have one?{" "}
            <Link to="/sign-in" className="text-ink underline underline-offset-4">
              Log in
            </Link>
          </p>
        </>
      )}
    </AuthFrame>
  );
}
