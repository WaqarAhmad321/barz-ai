import Bowser from "bowser";

export const USER_AGENT_MAX_LENGTH = 256;
export const DEVICE_LABEL_MAX_LENGTH = 64;
const UNKNOWN_DEVICE = "Unknown device";

export function boundedUserAgent(userAgent: string | undefined): string {
  return Array.from(userAgent ?? "")
    .slice(0, USER_AGENT_MAX_LENGTH)
    .join("");
}

export function deviceLabel(userAgent: string | undefined): string {
  if (userAgent === undefined || userAgent.trim() === "") {
    return UNKNOWN_DEVICE;
  }
  const parsed = Bowser.parse(userAgent);
  const browser = parsed.browser.name ?? "";
  const os = parsed.os.name ?? "";
  const label =
    browser !== "" && os !== ""
      ? `${browser} on ${os}`
      : browser !== ""
        ? browser
        : os !== ""
          ? os
          : UNKNOWN_DEVICE;
  return Array.from(label).slice(0, DEVICE_LABEL_MAX_LENGTH).join("");
}
