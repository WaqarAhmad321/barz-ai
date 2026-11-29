import type { Session } from "@barz/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, MonitorOff } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { useSession } from "@/shared/session/session-query";
import { endLocalSession, signOut } from "@/shared/session/sign-out";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/shared/ui/alert-dialog";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { endSession, signOutEverywhere } from "../api/auth-api";
import { sessionsQuery } from "../api/auth-keys";
import { formatDateTime } from "../lib/format-time";
import { authErrorMessage } from "../lib/server-errors";

function SessionRow({
  session,
  busy,
  onSignOut,
}: {
  session: Session;
  busy: boolean;
  onSignOut: (session: Session) => void;
}) {
  return (
    <li className="flex items-center gap-4 border-t border-line py-4 first:border-t-0">
      <Laptop aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-ink-soft" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 type-heading">
          <span className="min-w-0 break-words">{session.device_label}</span>
          {session.current && <Badge variant="outline">This device</Badge>}
        </p>
        <p className="type-label">
          Last active{" "}
          <time dateTime={session.last_used_at}>{formatDateTime(session.last_used_at)}</time>
          {" · Signed in "}
          <time dateTime={session.created_at}>{formatDateTime(session.created_at)}</time>
        </p>
      </div>
      <Button
        variant="secondary"
        disabled={busy}
        aria-label={`Sign out ${session.device_label}${session.current ? " (this device)" : ""}`}
        onClick={() => {
          onSignOut(session);
        }}
      >
        Sign out
      </Button>
    </li>
  );
}

function SignOutEverywhere({ onConfirm, pending }: { onConfirm: () => void; pending: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={pending}>
          Sign out everywhere
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out everywhere?</AlertDialogTitle>
          <AlertDialogDescription>
            Every device, including this one, will be signed out. Your work stays saved.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction destructive onClick={onConfirm}>
            Sign out everywhere
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SessionsSettingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useSession();
  const sessions = useQuery(sessionsQuery);
  const [signingOutCurrent, setSigningOutCurrent] = useState(false);

  const endOne = useMutation({
    mutationFn: endSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey }),
  });
  const endAll = useMutation({
    mutationFn: signOutEverywhere,
    onSuccess: () => {
      endLocalSession(queryClient, user?.id ?? null);
      void navigate("/sign-in", { replace: true });
    },
  });

  const signOutThisDevice = () => {
    setSigningOutCurrent(true);
    signOut(queryClient).then(
      () => {
        void navigate("/sign-in", { replace: true });
      },
      (error: unknown) => {
        setSigningOutCurrent(false);
        notifyError(toApiError(error));
      },
    );
  };

  const signOutSession = (session: Session) => {
    if (session.current) {
      signOutThisDevice();
      return;
    }
    endOne.mutate(session.id);
  };

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <PageTitle parts={["Sessions", "Settings"]} />
      <header className="flex flex-col gap-2">
        <h1 className="type-display">Sessions</h1>
        <p className="type-body text-ink-soft">
          The devices where you&apos;re signed in. Sign out any you don&apos;t recognise.
        </p>
      </header>

      {sessions.isPending && <LoadingBlock label="Loading your sessions" />}
      {sessions.isError && (
        <ErrorState
          title="We couldn't load your sessions"
          detail={authErrorMessage(toApiError(sessions.error))}
          onRetry={() => void sessions.refetch()}
          retrying={sessions.isFetching}
        />
      )}
      {sessions.isSuccess && sessions.data.items.length === 0 && (
        <EmptyState icon={MonitorOff} title="No other sessions" />
      )}
      {sessions.isSuccess && sessions.data.items.length > 0 && (
        <>
          <ul aria-label="Signed-in devices" className="flex flex-col">
            {sessions.data.items.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                busy={signingOutCurrent || (endOne.isPending && endOne.variables === session.id)}
                onSignOut={signOutSession}
              />
            ))}
          </ul>
          <div>
            <SignOutEverywhere
              pending={endAll.isPending}
              onConfirm={() => {
                endAll.mutate();
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
