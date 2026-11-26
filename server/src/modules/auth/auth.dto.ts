import type { CurrentAccount, ProfileSummary, Session } from "@barz/shared";
import type { SessionRecord, UserRecord } from "./auth.repository.js";

export function toCurrentAccount(user: UserRecord, profile: ProfileSummary): CurrentAccount {
  return {
    id: user.id,
    email: user.email,
    email_verified: user.email_verified_at !== null,
    created_at: user.created_at.toISOString(),
    profile,
  };
}

export function toSessionDto(session: SessionRecord, currentSessionId: string | null): Session {
  return {
    id: session.id,
    device_label: session.device_label,
    created_at: session.created_at.toISOString(),
    last_used_at: session.last_used_at.toISOString(),
    current: session.id === currentSessionId,
  };
}
