const SECONDS_PER_MINUTE = 60;

export function linkCommand(code: string): string {
  return `link ${code}`;
}

// A wa.me chat with the bot, the link command already typed in.
export function waMeLink(botNumber: string, code: string): string {
  return `https://wa.me/${botNumber.replace(/^\+/, "")}?text=${encodeURIComponent(linkCommand(code))}`;
}

export function secondsLeft(expiresAt: string, nowMs: number): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000));
}

// 600 → "10:00", 59 → "0:59".
export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return `${String(minutes)}:${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}`;
}
