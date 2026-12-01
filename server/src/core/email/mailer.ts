import { randomBytes } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import nodemailer from "nodemailer";
import type { AppConfig } from "../../config.js";
import type { Clock } from "../clock.js";
import type { IntegrationStatus } from "../integrations/availability.js";
import type { Logger } from "../logger.js";
import { renderMail, type MailMessage } from "./templates.js";

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 20_000;

export interface Mailer {
  readonly status: IntegrationStatus;
  verify(): Promise<void>;
  send(to: string, message: MailMessage): Promise<void>;
}

export class MailUnavailableError extends Error {
  readonly code = "mail_unavailable";

  constructor() {
    super("Email delivery is not configured on this server.");
    this.name = "MailUnavailableError";
  }
}

export interface MailerDeps {
  mail: AppConfig["mail"];
  clock: Clock;
  logger: Logger;
}

function unconfiguredMailer(): Mailer {
  return {
    status: "unconfigured",
    verify: () => Promise.reject(new MailUnavailableError()),
    send: () => Promise.reject(new MailUnavailableError()),
  };
}

function smtpMailer(mail: AppConfig["mail"], smtp: NonNullable<AppConfig["mail"]["smtp"]>): Mailer {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: !smtp.secure,
    auth: { user: smtp.user, pass: smtp.password },
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  });
  return {
    status: "ok",
    async verify() {
      await transport.verify();
    },
    async send(to, message) {
      const rendered = renderMail(message);
      await transport.sendMail({ from: mail.from, to, ...rendered });
    },
  };
}

// Development and e2e only: each message becomes an .eml file plus a .json file with its data,
// which the browser journeys read to follow verification and reset links.
function fileMailer(mail: AppConfig["mail"], clock: Clock): Mailer {
  const dir = resolve(mail.dir);
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: "unix",
  });
  return {
    status: "ok",
    async verify() {
      await mkdir(dir, { recursive: true });
    },
    async send(to, message) {
      const rendered = renderMail(message);
      const info = await transport.sendMail({ from: mail.from, to, ...rendered });
      const stamp = clock.now().toISOString().replaceAll(":", "-");
      const base = join(dir, `${stamp}-${message.template}-${randomBytes(6).toString("hex")}`);
      await mkdir(dir, { recursive: true });
      await writeFile(`${base}.eml`, info.message);
      // Written under a temporary name and renamed, so a reader never sees half a file.
      await writeFile(
        `${base}.json.tmp`,
        `${JSON.stringify({ template: message.template, to, subject: rendered.subject, data: message.data }, null, 2)}\n`,
      );
      await rename(`${base}.json.tmp`, `${base}.json`);
    },
  };
}

export function createMailer({ mail, clock, logger }: MailerDeps): Mailer {
  if (mail.transport === "file") {
    return fileMailer(mail, clock);
  }
  if (mail.smtp === null) {
    logger.error("MAIL_TRANSPORT is smtp but SMTP_HOST, SMTP_USER and SMTP_PASSWORD are unset");
    return unconfiguredMailer();
  }
  return smtpMailer(mail, mail.smtp);
}
