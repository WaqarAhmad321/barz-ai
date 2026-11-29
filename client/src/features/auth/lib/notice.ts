import { z } from "zod";

export const authNotice = z.enum(["password_changed", "account_deleted"]);
export type AuthNotice = z.infer<typeof authNotice>;

const noticeState = z.object({ notice: authNotice });

export function noticeFrom(state: unknown): AuthNotice | null {
  const parsed = noticeState.safeParse(state);
  return parsed.success ? parsed.data.notice : null;
}

export const NOTICE_TEXT: Record<AuthNotice, string> = {
  password_changed: "Password changed. Sign in with your new password.",
  account_deleted: "Your account is being deleted. Everything in it will be gone in a few minutes.",
};
