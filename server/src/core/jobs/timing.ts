export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 20_000;
export const SWEEP_INTERVAL_MS = 30_000;
export const PROGRESS_WRITE_INTERVAL_MS = 2_000;
export const MAX_DEFERRAL_MS = 24 * 60 * 60 * 1_000;
export const SUCCEEDED_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;
export const FAILED_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

const BACKOFF_BASE_MS = 15_000;
const BACKOFF_CAP_MS = 10 * 60 * 1_000;
const JITTER_MIN = 0.8;
const JITTER_SPAN = 0.4;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const exponential = BACKOFF_BASE_MS * 2 ** Math.max(0, attempt - 1);
  return Math.round(Math.min(BACKOFF_CAP_MS, exponential) * (JITTER_MIN + JITTER_SPAN * random()));
}

export function leaseUntil(now: Date, leaseMs: number = LEASE_MS): Date {
  return new Date(now.getTime() + leaseMs);
}

export function isLeaseExpired(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil === null || lockedUntil.getTime() < now.getTime();
}

export type JobSchedule = { every_ms: number } | { daily_at: string; time_zone: string };

const DAILY_AT = /^([01]\d|2[0-3]):([0-5]\d)$/;

function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return asUtc - Math.floor(at.getTime() / 1_000) * 1_000;
}

function wallClockToInstant(dayStartUtcMs: number, minutes: number, timeZone: string): Date {
  const guess = new Date(dayStartUtcMs + minutes * MS_PER_MINUTE);
  const first = new Date(guess.getTime() - zoneOffsetMs(guess, timeZone));
  return new Date(guess.getTime() - zoneOffsetMs(first, timeZone));
}

// The first daily_at wall-clock time in time_zone strictly after `after`.
export function nextDailyRun(after: Date, dailyAt: string, timeZone: string): Date {
  const match = DAILY_AT.exec(dailyAt);
  if (match === null) {
    throw new Error(`daily_at must be HH:MM; got ${dailyAt}.`);
  }
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  const local = new Date(after.getTime() + zoneOffsetMs(after, timeZone));
  const localDayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  for (let day = 0; day <= 2; day += 1) {
    const candidate = wallClockToInstant(localDayStart + day * MS_PER_DAY, minutes, timeZone);
    if (candidate.getTime() > after.getTime()) {
      return candidate;
    }
  }
  throw new Error("No daily run found within two days.");
}

export function nextScheduledRun(schedule: JobSchedule, startedAt: Date): Date {
  if ("every_ms" in schedule) {
    return new Date(startedAt.getTime() + schedule.every_ms);
  }
  return nextDailyRun(startedAt, schedule.daily_at, schedule.time_zone);
}
