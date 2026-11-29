import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, timestamp } from "./common.js";
import { accepted, created, endpoint, noContent, ok } from "./http.js";
import { withCodePointLength } from "./text.js";

export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
const TOKEN_MAX_LENGTH = 128;
const DEVICE_LABEL_MAX_LENGTH = 64;

export const email = z
  .string()
  .trim()
  .max(EMAIL_MAX_LENGTH)
  .regex(z.regexes.email, "Must be an email address.")
  .meta({ format: "email", example: "artist@example.com" });

export const newPassword = withCodePointLength(z.string().normalize("NFKC"), {
  min: PASSWORD_MIN_LENGTH,
  max: PASSWORD_MAX_LENGTH,
}).meta({
  description:
    "NFKC-normalised, never trimmed, 10–128 characters; the server also refuses the 10,000 most common passwords.",
});

const enteredPassword = z.string().normalize("NFKC").min(1).max(PASSWORD_MAX_LENGTH);

export const authToken = z.string().min(1).max(TOKEN_MAX_LENGTH).meta({
  description: "The token from the email link. A malformed token answers `token_invalid`.",
});

function passwordDiffersFromEmail(credentials: { email: string; password: string }): boolean {
  const lowered = credentials.password.toLowerCase();
  const address = credentials.email.toLowerCase();
  const localPart = address.split("@")[0] ?? address;
  return lowered !== address && lowered !== localPart;
}

export const signUpRequest = z
  .strictObject({ email, password: newPassword })
  .refine(passwordDiffersFromEmail, {
    path: ["password"],
    error: "Must not be your email address.",
  })
  .meta({ id: "SignUpRequest" });
export type SignUpRequest = z.infer<typeof signUpRequest>;

export const checkEmailResponse = z
  .object({ status: z.literal("check_email") })
  .meta({ id: "CheckEmailResponse" });
export type CheckEmailResponse = z.infer<typeof checkEmailResponse>;

export const verifyEmailRequest = z
  .strictObject({ token: authToken })
  .meta({ id: "VerifyEmailRequest" });
export type VerifyEmailRequest = z.infer<typeof verifyEmailRequest>;

export const verifyEmailResponse = z
  .object({ email_verified: z.literal(true) })
  .meta({ id: "VerifyEmailResponse" });
export type VerifyEmailResponse = z.infer<typeof verifyEmailResponse>;

export const verificationResent = z
  .object({ resend_available_at: timestamp })
  .meta({ id: "VerificationResent" });
export type VerificationResent = z.infer<typeof verificationResent>;

export const signInRequest = z
  .strictObject({ email, password: enteredPassword })
  .meta({ id: "SignInRequest" });
export type SignInRequest = z.infer<typeof signInRequest>;

export const profileSummary = z
  .object({
    artist_name: z.string().nullable(),
    avatar_url: z.string().nullable().meta({ description: "`/api/v1/files/{file_id}` or null." }),
    onboarding_completed: z.boolean(),
  })
  .meta({ id: "ProfileSummary" });
export type ProfileSummary = z.infer<typeof profileSummary>;

export const currentAccount = z
  .object({
    id: objectId,
    email: z.string(),
    email_verified: z.boolean(),
    created_at: timestamp,
    profile: profileSummary,
  })
  .meta({ id: "CurrentAccount" });
export type CurrentAccount = z.infer<typeof currentAccount>;

export const session = z
  .object({
    id: objectId,
    device_label: z.string().max(DEVICE_LABEL_MAX_LENGTH),
    created_at: timestamp,
    last_used_at: timestamp,
    current: z.boolean(),
  })
  .meta({ id: "Session" });
export type Session = z.infer<typeof session>;

export const sessionPage = pageOf(session).meta({ id: "SessionPage" });
export type SessionPage = z.infer<typeof sessionPage>;

export const sessionParams = z.object({ session_id: objectId });

export const passwordResetRequest = z.strictObject({ email }).meta({ id: "PasswordResetRequest" });
export type PasswordResetRequest = z.infer<typeof passwordResetRequest>;

export const passwordReset = z
  .strictObject({ token: authToken, new_password: newPassword })
  .meta({ id: "PasswordReset" });
export type PasswordReset = z.infer<typeof passwordReset>;

export const passwordChange = z
  .strictObject({ current_password: enteredPassword, new_password: newPassword })
  .refine((change) => change.current_password !== change.new_password, {
    path: ["new_password"],
    error: "Must differ from your current password.",
  })
  .meta({ id: "PasswordChange" });
export type PasswordChange = z.infer<typeof passwordChange>;

export const accountDeletionRequest = z
  .strictObject({ password: enteredPassword })
  .meta({ id: "AccountDeletionRequest" });
export type AccountDeletionRequest = z.infer<typeof accountDeletionRequest>;

export const accountDeletionScheduled = z
  .object({ status: z.literal("scheduled") })
  .meta({ id: "AccountDeletionScheduled" });
export type AccountDeletionScheduled = z.infer<typeof accountDeletionScheduled>;

export const deleteAccountJobPayload = z.strictObject({ user_id: objectId });
export type DeleteAccountJobPayload = z.infer<typeof deleteAccountJobPayload>;

export const authEndpoints: RouteConfig[] = [
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/accounts",
    operationId: "signUp",
    summary: "Sign up",
    description:
      "Creates an unverified account and emails a verification link. The answer is the same whether or not the email already has an account; no session is created.",
    access: "anyone",
    body: { kind: "json", schema: signUpRequest },
    success: { 202: accepted("Check your email.", checkEmailResponse) },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/email-verifications",
    operationId: "verifyEmail",
    summary: "Verify email with a token",
    description: "The token alone decides; no session is created or changed.",
    access: "anyone",
    body: { kind: "json", schema: verifyEmailRequest },
    success: { 200: ok("The email is verified.", verifyEmailResponse) },
    errors: { 400: ["token_invalid"] },
    error_notes: { 400: "`token_invalid`: unknown, used or expired; the answer never says which." },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/verification-emails",
    operationId: "resendVerification",
    summary: "Resend the verification email",
    description: "Earlier links stop working. One send per 60 s, five per day.",
    access: "user",
    success: { 202: accepted("A new link is on its way.", verificationResent) },
    errors: { 409: ["email_already_verified"] },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/sessions",
    operationId: "signIn",
    summary: "Sign in",
    description:
      "Sets a new session cookie (revoking one the browser already had) and answers like `GET /me`. Failures never say whether the account exists.",
    access: "anyone",
    body: { kind: "json", schema: signInRequest },
    success: { 201: created("Signed in.", currentAccount) },
    errors: { 401: ["invalid_credentials"] },
  }),
  endpoint({
    module: "auth",
    method: "get",
    path: "/auth/sessions",
    operationId: "listSessions",
    summary: "List my sessions",
    description: "Most recently used first; `current` marks the requesting device.",
    access: "user",
    query: paginationQuery,
    success: { 200: ok("A page of sessions.", sessionPage) },
  }),
  endpoint({
    module: "auth",
    method: "delete",
    path: "/auth/sessions/current",
    operationId: "signOut",
    summary: "Sign out",
    description: "Ends the current session and clears the cookie; idempotent without a session.",
    access: "anyone",
    success: { 204: noContent("Signed out.") },
  }),
  endpoint({
    module: "auth",
    method: "delete",
    path: "/auth/sessions/{session_id}",
    operationId: "endSession",
    summary: "End one session",
    description:
      "Ending the current session also clears the cookie. Another user's session is 404.",
    access: "user",
    params: sessionParams,
    success: { 204: noContent("The session is ended.") },
  }),
  endpoint({
    module: "auth",
    method: "delete",
    path: "/auth/sessions",
    operationId: "signOutEverywhere",
    summary: "Sign out everywhere",
    description: "Ends every session of the account, including this one.",
    access: "user",
    success: { 204: noContent("Every session is ended.") },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/password-reset-requests",
    operationId: "requestPasswordReset",
    summary: "Ask for a reset link",
    description:
      "Answers the same whether or not an account exists. The link works for 30 minutes.",
    access: "anyone",
    body: { kind: "json", schema: passwordResetRequest },
    success: { 202: accepted("If an account exists, a link is on its way.", checkEmailResponse) },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/auth/password-resets",
    operationId: "resetPassword",
    summary: "Set a new password with a token",
    description:
      "Changes the password, ends every session, marks the email verified and creates no session. A weak password leaves the token usable.",
    access: "anyone",
    body: { kind: "json", schema: passwordReset },
    success: { 204: noContent("The password is changed; sign in with it.") },
    errors: { 400: ["token_invalid"] },
  }),
  endpoint({
    module: "auth",
    method: "get",
    path: "/me",
    operationId: "getCurrentAccount",
    summary: "Current account and profile summary",
    description: "Works for unverified accounts too; a stale cookie is cleared on 401.",
    access: "user",
    success: { 200: ok("The signed-in account.", currentAccount) },
  }),
  endpoint({
    module: "auth",
    method: "put",
    path: "/me/password",
    operationId: "changePassword",
    summary: "Change password",
    description:
      "Ends every other session and gives this device a fresh session cookie. Five wrong current passwords in 15 minutes answer 429.",
    access: "user",
    body: { kind: "json", schema: passwordChange },
    success: { 204: noContent("The password is changed.") },
    errors: { 400: ["password_incorrect"] },
  }),
  endpoint({
    module: "auth",
    method: "post",
    path: "/me/deletion",
    operationId: "deleteAccount",
    summary: "Delete my account",
    description:
      "Clears the cookie, ends every session and schedules the deletion of everything in the account 15 minutes later.",
    access: "user",
    body: { kind: "json", schema: accountDeletionRequest },
    success: { 202: accepted("The deletion is scheduled.", accountDeletionScheduled) },
    errors: { 400: ["password_incorrect"] },
  }),
];
