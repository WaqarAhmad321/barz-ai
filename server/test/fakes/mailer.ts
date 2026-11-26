import type { IntegrationStatus } from "../../src/core/integrations/availability.js";
import type { MailTemplate, MailTemplateData, Mailer } from "../../src/core/integrations/mailer.js";

export interface SentMail {
  template: MailTemplate;
  to: string;
  data: MailTemplateData[MailTemplate];
}

export class FakeMailer implements Mailer {
  status: IntegrationStatus = "ok";
  readonly sent: SentMail[] = [];

  send<Template extends MailTemplate>(
    template: Template,
    to: string,
    data: MailTemplateData[Template],
  ): Promise<void> {
    this.sent.push({ template, to, data });
    return Promise.resolve();
  }
}
