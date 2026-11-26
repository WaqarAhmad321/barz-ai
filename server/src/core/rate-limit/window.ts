export interface RateLimitPolicy {
  name: string;
  limit: number;
  window_ms: number;
}

export interface WindowState {
  hits: number;
  expires_at: Date;
}

const MS_PER_SECOND = 1_000;

export function secondsUntilReset(expiresAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / MS_PER_SECOND));
}

export function isAtLimit(state: WindowState | null, limit: number, now: Date): boolean {
  return state !== null && state.expires_at.getTime() > now.getTime() && state.hits >= limit;
}

export function isOverLimit(state: WindowState, limit: number): boolean {
  return state.hits > limit;
}
