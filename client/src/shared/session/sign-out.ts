import type { QueryClient } from "@tanstack/react-query";
import { http } from "@/shared/api/http";
import { removeDraftCopiesExcept, removeDraftCopiesOf } from "./device-copies";
import { clearLandingIntent } from "./landing-intent";
import { sessionQuery, type SessionUser } from "./session-query";

export const SESSION_CHANNEL_NAME = "barz:session";
const SIGNED_OUT_MESSAGE = "signed-out";

type BeforeSignOutTask = () => Promise<unknown>;
const beforeSignOutTasks = new Set<BeforeSignOutTask>();

export function registerBeforeSignOut(task: BeforeSignOutTask): () => void {
  beforeSignOutTasks.add(task);
  return () => {
    beforeSignOutTasks.delete(task);
  };
}

function openSessionChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(SESSION_CHANNEL_NAME);
}

export function endLocalSession(queryClient: QueryClient, userId: string | null): void {
  queryClient.clear();
  if (userId !== null) {
    removeDraftCopiesOf(userId);
  }
}

export async function signOut(queryClient: QueryClient): Promise<void> {
  await Promise.allSettled([...beforeSignOutTasks].map((task) => task()));
  const user = queryClient.getQueryData(sessionQuery.queryKey) ?? null;
  await http.delete("/auth/sessions/current");
  endLocalSession(queryClient, user?.id ?? null);
  const channel = openSessionChannel();
  channel?.postMessage(SIGNED_OUT_MESSAGE);
  channel?.close();
}

export function onSignedOutElsewhere(listener: () => void): () => void {
  const channel = openSessionChannel();
  if (channel === null) {
    return () => undefined;
  }
  channel.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.data === SIGNED_OUT_MESSAGE) {
      listener();
    }
  });
  return () => {
    channel.close();
  };
}

export function handleSignedIn(queryClient: QueryClient, user: SessionUser): void {
  queryClient.setQueryData(sessionQuery.queryKey, user);
  removeDraftCopiesExcept(user.id);
  if (user.profile.onboarding_completed) {
    clearLandingIntent();
  }
}
