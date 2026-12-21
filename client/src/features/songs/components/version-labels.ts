import type { VersionReason } from "@barz/shared";

export const REASON_LABELS: Record<VersionReason, string> = {
  manual: "Saved by you",
  finished: "Finished",
  before_restore: "Before a restore",
  ai_accept: "Before an AI change",
  take: "Recorded against",
  before_import: "Before WhatsApp import",
};

export function versionName(version: {
  number: number;
  name: string | null;
  reason: VersionReason;
  context: { restored_from_version_id?: string | undefined } | null;
}): string {
  if (version.name !== null) {
    return version.name;
  }
  return `v${String(version.number)} · ${REASON_LABELS[version.reason]}`;
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
