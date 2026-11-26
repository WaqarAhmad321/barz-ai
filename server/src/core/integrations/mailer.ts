import type { AppConfig } from "../../config.js";
import type { Logger } from "../logger.js";
import type { IntegrationStatus } from "./availability.js";

export interface MailTemplateData {
  verify_email: { verify_url: string; expires_in_hours: number };
  account_exists: { sign_in_url: string; reset_request_url: string };
  reset_password: { reset_url: string; expires_in_minutes: number };
  password_changed: { changed_at: string; reset_request_url: string };
  account_deleted: Record<string, never>;
}
export type MailTemplate = keyof MailTemplateData;

export interface Mailer {
  readonly status: IntegrationStatus;
  send<Template extends MailTemplate>(
    template: Template,
    to: string,
    data: MailTemplateData[Template],
  ): Promise<void>;
}

export class MailUnavailableError extends Error {
  readonly code = "mail_unavailable";

  constructor() {
    super("Email delivery is not configured on this server.");
    this.name = "MailUnavailableError";
  }
}

const unconfiguredMailer: Mailer = {
  status: "unconfigured",
  send: () => Promise.reject(new MailUnavailableError()),
};

// The SMTP and file transports land with core's email work; until then every transport reports
// itself unconfigured, and readiness shows mail as unconfigured.
export function createMailer(mail: AppConfig["mail"], logger: Logger): Mailer {
  if (mail.transport === "smtp" && mail.smtp === null) {
    logger.error("MAIL_TRANSPORT is smtp but SMTP_HOST, SMTP_USER and SMTP_PASSWORD are unset");
  }
  return unconfiguredMailer;
}
