import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { sessionQuery, type SessionUser } from "@/shared/session/session-query";
import { signOut } from "@/shared/session/sign-out";
import { Button } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { verifyEmail } from "../api/auth-api";
import { AuthFrame } from "../components/auth-frame";
import { ResendVerification } from "../components/resend-verification";
import { readFragmentToken } from "../lib/fragment-token";
import { authErrorMessage } from "../lib/server-errors";

const TOKEN_INVALID = "token_invalid";

function SignInLink({ label = "Log in" }: { label?: string }) {
  return (
    <Button asChild>
      <Link to="/sign-in">{label}</Link>
    </Button>
  );
}

function TokenVerification({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);
  const started = useRef(false);
  const mutation = useMutation({
    mutationFn: verifyEmail,
    meta: { errorsShownInline: true },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeyRoots.session }),
  });
  const { mutate } = mutation;

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    mutate(token);
  }, [mutate, token]);

  if (mutation.isError) {
    const error = toApiError(mutation.error);
    if (error.code !== TOKEN_INVALID) {
      return (
        <ErrorState
          title="We couldn't verify your email"
          detail={authErrorMessage(error)}
          onRetry={() => {
            mutate(token);
          }}
        />
      );
    }
    return (
      <>
        <h1 className="type-display">This link has expired or was already used</h1>
        <p className="type-body text-ink-soft">
          Verification links work once and expire after 24 hours.
        </p>
        {session.isPending ? (
          <LoadingBlock label="Checking your account" />
        ) : session.data ? (
          <ResendVerification />
        ) : (
          <SignInLink />
        )}
      </>
    );
  }

  if (mutation.isSuccess) {
    return (
      <>
        <h1 className="type-display">Email verified</h1>
        <p className="type-body text-ink-soft">Your address is confirmed.</p>
        {session.isPending ? (
          <LoadingBlock label="Checking your account" />
        ) : session.data ? (
          <Button asChild>
            <Link to="/">Continue</Link>
          </Button>
        ) : (
          <SignInLink />
        )}
      </>
    );
  }

  return (
    <>
      <h1 className="type-display">Verifying your email</h1>
      <LoadingBlock label="Verifying your email" />
    </>
  );
}

function CheckYourInbox({ user }: { user: SessionUser }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const signOutAndRestart = () => {
    setSigningOut(true);
    signOut(queryClient).then(
      () => {
        void navigate("/sign-up", { replace: true });
      },
      (error: unknown) => {
        setSigningOut(false);
        notifyError(toApiError(error));
      },
    );
  };

  return (
    <>
      <h1 className="type-display">Check your inbox</h1>
      <p className="type-body text-ink-soft">
        We sent a verification link to <strong className="text-ink">{user.email}</strong>. Open it
        to start using the studio.
      </p>
      <ResendVerification />
      <Button
        variant="link"
        className="self-start"
        disabled={signingOut}
        onClick={signOutAndRestart}
      >
        Wrong email? Sign out and sign up again
      </Button>
    </>
  );
}

function InboxGate() {
  const session = useQuery({ ...sessionQuery, refetchOnWindowFocus: "always" });

  if (session.isPending) {
    return <LoadingBlock label="Loading your account" />;
  }
  if (session.isError) {
    return (
      <ErrorState
        title="We couldn't load your account"
        detail={authErrorMessage(toApiError(session.error))}
        onRetry={() => void session.refetch()}
        retrying={session.isFetching}
      />
    );
  }
  if (session.data === null) {
    return (
      <>
        <h1 className="type-display">Verify your email</h1>
        <p className="type-body text-ink-soft">
          Log in to see where we sent your verification link, or open the link from your email.
        </p>
        <SignInLink />
      </>
    );
  }
  if (session.data.email_verified) {
    return <Navigate to="/" replace />;
  }
  return <CheckYourInbox user={session.data} />;
}

export function VerifyEmailPage() {
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const fragmentToken = readFragmentToken(hash);
  const [token, setToken] = useState(fragmentToken);

  if (fragmentToken !== null && fragmentToken !== token) {
    setToken(fragmentToken);
  }

  useEffect(() => {
    if (hash !== "") {
      void navigate({ pathname, search }, { replace: true });
    }
  }, [hash, pathname, search, navigate]);

  return (
    <AuthFrame>
      <PageTitle parts={["Verify your email"]} />
      {token === null ? <InboxGate /> : <TokenVerification key={token} token={token} />}
    </AuthFrame>
  );
}
