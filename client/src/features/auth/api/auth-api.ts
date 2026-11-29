import {
  accountDeletionScheduled,
  checkEmailResponse,
  currentAccount,
  sessionPage,
  verificationResent,
  verifyEmailResponse,
  type AccountDeletionRequest,
  type PasswordChange,
  type PasswordResetRequest,
  type SignInRequest,
  type SignUpRequest,
} from "@barz/shared";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";

const SESSIONS_PAGE_SIZE = 20;

export function signUp(body: SignUpRequest) {
  return request(checkEmailResponse, { method: "POST", url: "/auth/accounts", data: body });
}

export function signIn(body: SignInRequest) {
  return request(currentAccount, { method: "POST", url: "/auth/sessions", data: body });
}

export function verifyEmail(token: string) {
  return request(verifyEmailResponse, {
    method: "POST",
    url: "/auth/email-verifications",
    data: { token },
  });
}

export function resendVerification() {
  return request(verificationResent, { method: "POST", url: "/auth/verification-emails" });
}

export function requestPasswordReset(body: PasswordResetRequest) {
  return request(checkEmailResponse, {
    method: "POST",
    url: "/auth/password-reset-requests",
    data: body,
  });
}

export async function resetPassword(body: { token: string; new_password: string }): Promise<void> {
  await http.post("/auth/password-resets", body);
}

export async function changePassword(body: PasswordChange): Promise<void> {
  await http.put("/me/password", body);
}

export function deleteAccount(body: AccountDeletionRequest) {
  return request(accountDeletionScheduled, { method: "POST", url: "/me/deletion", data: body });
}

export function listSessions(signal?: AbortSignal) {
  return request(sessionPage, {
    method: "GET",
    url: "/auth/sessions",
    params: { limit: SESSIONS_PAGE_SIZE },
    ...(signal === undefined ? {} : { signal }),
  });
}

export async function endSession(sessionId: string): Promise<void> {
  await http.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
}

export async function signOutEverywhere(): Promise<void> {
  await http.delete("/auth/sessions");
}
