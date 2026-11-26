import type { Mailer } from "../../src/core/email/mailer.js";
import type { MailMessage, MailTemplate } from "../../src/core/email/templates.js";
import type { IntegrationStatus } from "../../src/core/integrations/availability.js";

export interface SentMail {
  template: MailTemplate;
  to: string;
  data: MailMessage["data"];
}

export class FakeMailer implements Mailer {
  status: IntegrationStatus = "ok";
  readonly sent: SentMail[] = [];
  failWith: Error | null = null;

  verify(): Promise<void> {
    return Promise.resolve();
  }

  send(to: string, message: MailMessage): Promise<void> {
    if (this.failWith !== null) {
      return Promise.reject(this.failWith);
    }
    this.sent.push({ template: message.template, to, data: message.data });
    return Promise.resolve();
  }
}
