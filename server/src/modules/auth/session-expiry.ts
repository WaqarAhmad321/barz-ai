const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export const SESSION_IDLE_MS = 30 * MS_PER_DAY;
export const SESSION_ABSOLUTE_MS = 90 * MS_PER_DAY;
export const SESSION_TOUCH_INTERVAL_MS = MS_PER_HOUR;
export const SESSIONS_PER_USER_MAX = 20;

export interface SessionTimes {
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  absolute_expires_at: Date;
}

export function slidingExpiry(now: Date, absoluteExpiresAt: Date): Date {
  return new Date(Math.min(now.getTime() + SESSION_IDLE_MS, absoluteExpiresAt.getTime()));
}

export function newSessionTimes(now: Date): SessionTimes {
  const absolute = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  return {
    created_at: now,
    last_used_at: now,
    expires_at: slidingExpiry(now, absolute),
    absolute_expires_at: absolute,
  };
}

export function isSessionLive(
  times: Pick<SessionTimes, "expires_at" | "absolute_expires_at">,
  now: Date,
): boolean {
  return (
    times.expires_at.getTime() > now.getTime() &&
    times.absolute_expires_at.getTime() > now.getTime()
  );
}

export function needsTouch(lastUsedAt: Date, now: Date): boolean {
  return now.getTime() - lastUsedAt.getTime() >= SESSION_TOUCH_INTERVAL_MS;
}
