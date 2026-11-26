import { z } from "zod";
import type { JobRef } from "@barz/shared";
import type { ClientSession } from "mongoose";
import { RetryableJobError } from "../jobs/errors.js";
import type { JobQueue } from "../jobs/queue.js";
import { MailUnavailableError, type Mailer } from "./mailer.js";
import {
  MAIL_TEMPLATES,
  parseMailMessage,
  type MailTemplate,
  type MailTemplateData,
} from "./templates.js";

const sendEmailPayload = z.strictObject({
  template: z.enum(MAIL_TEMPLATES),
  to: z.email(),
  data: z.record(z.string(), z.unknown()),
});

export interface EmailService {
  queueEmail<Template extends MailTemplate>(
    template: Template,
    to: string,
    data: MailTemplateData[Template],
    ownerId: string | null,
    options?: { session?: ClientSession },
  ): Promise<JobRef>;
}

function errorCodeOf(error: unknown): string | null {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : null;
}

export function registerSendEmail(jobs: JobQueue, mailer: Mailer): void {
  jobs.register("send_email", {
    payload_schema: sendEmailPayload,
    concurrency: 2,
    timeout_ms: 30_000,
    max_attempts: 6,
    delete_on_success: true,
    redact_payload_on_failure: (payload) => ({ template: payload.template }),
    async handler(payload, ctx) {
      const message = parseMailMessage(payload.template, payload.data);
      try {
        await mailer.send(payload.to, message);
      } catch (error) {
        if (error instanceof MailUnavailableError) {
          throw new RetryableJobError("mail_unavailable", "Email is unavailable right now.");
        }
        ctx.logger.warn(
          { template: payload.template, smtp_code: errorCodeOf(error) },
          "mail delivery failed",
        );
        throw new RetryableJobError("handler_failed", "The email could not be sent yet.");
      }
      ctx.logger.info({ template: payload.template }, "mail sent");
      return undefined;
    },
  });
}

export function createEmailService(jobs: JobQueue): EmailService {
  return {
    async queueEmail(template, to, data, ownerId, options = {}) {
      const message = parseMailMessage(template, data);
      return await jobs.enqueue(
        "send_email",
        { template: message.template, to, data: message.data },
        ownerId,
        options,
      );
    },
  };
}
