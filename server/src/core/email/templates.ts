import { z } from "zod";

const link = z.url({ protocol: /^https?$/ });

export const MAIL_TEMPLATE_SCHEMAS = {
  verify_email: z.strictObject({
    verify_url: link,
    expires_in_hours: z.number().int().positive(),
  }),
  account_exists: z.strictObject({ sign_in_url: link, reset_request_url: link }),
  reset_password: z.strictObject({
    reset_url: link,
    expires_in_minutes: z.number().int().positive(),
  }),
  password_changed: z.strictObject({ changed_at: z.iso.datetime(), reset_request_url: link }),
  account_deleted: z.strictObject({}),
};

export type MailTemplate = keyof typeof MAIL_TEMPLATE_SCHEMAS;
export const MAIL_TEMPLATES = Object.keys(MAIL_TEMPLATE_SCHEMAS).filter(
  (name): name is MailTemplate => Object.hasOwn(MAIL_TEMPLATE_SCHEMAS, name),
);
export type MailTemplateData = {
  [Template in MailTemplate]: z.infer<(typeof MAIL_TEMPLATE_SCHEMAS)[Template]>;
};
export type MailMessage = {
  [Template in MailTemplate]: { template: Template; data: MailTemplateData[Template] };
}[MailTemplate];

export function parseMailMessage(template: MailTemplate, data: unknown): MailMessage {
  switch (template) {
    case "verify_email":
      return { template, data: MAIL_TEMPLATE_SCHEMAS.verify_email.parse(data) };
    case "account_exists":
      return { template, data: MAIL_TEMPLATE_SCHEMAS.account_exists.parse(data) };
    case "reset_password":
      return { template, data: MAIL_TEMPLATE_SCHEMAS.reset_password.parse(data) };
    case "password_changed":
      return { template, data: MAIL_TEMPLATE_SCHEMAS.password_changed.parse(data) };
    case "account_deleted":
      return { template, data: MAIL_TEMPLATE_SCHEMAS.account_deleted.parse(data) };
  }
}

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

interface Paragraph {
  text: string;
  link?: { label: string; href: string };
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function render(subject: string, paragraphs: readonly Paragraph[]): RenderedMail {
  const text = [
    ...paragraphs.map((p) => (p.link === undefined ? p.text : `${p.text}\n${p.link.href}`)),
    "BARZ AI",
  ].join("\n\n");
  const body = paragraphs
    .map((p) => {
      const linkHtml =
        p.link === undefined
          ? ""
          : `<br><a href="${escapeHtml(p.link.href)}">${escapeHtml(p.link.label)}</a>`;
      return `<p>${escapeHtml(p.text)}${linkHtml}</p>`;
    })
    .join("\n");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="font-family: system-ui, sans-serif; line-height: 1.5; max-width: 560px;">
${body}
<p>BARZ AI</p>
</body></html>
`;
  return { subject, text, html };
}

export function renderMail(message: MailMessage): RenderedMail {
  switch (message.template) {
    case "verify_email":
      return render("Verify your email for BARZ AI", [
        { text: "Welcome to BARZ AI. Confirm this is your email to open the studio." },
        {
          text: "Verify your email:",
          link: { label: "Verify email", href: message.data.verify_url },
        },
        {
          text: `The link works for ${String(message.data.expires_in_hours)} hours. If you didn't sign up, ignore this email.`,
        },
      ]);
    case "account_exists":
      return render("You already have a BARZ AI account", [
        { text: "Someone tried to sign up with this email, but it already has an account." },
        { text: "Sign in:", link: { label: "Sign in", href: message.data.sign_in_url } },
        {
          text: "Forgot your password? Ask for a reset link:",
          link: { label: "Reset password", href: message.data.reset_request_url },
        },
      ]);
    case "reset_password":
      return render("Reset your BARZ AI password", [
        { text: "Set a new password for your BARZ AI account:" },
        {
          text: "Reset password:",
          link: { label: "Reset password", href: message.data.reset_url },
        },
        {
          text: `The link works for ${String(message.data.expires_in_minutes)} minutes and only once. If you didn't ask for it, ignore this email.`,
        },
      ]);
    case "password_changed":
      return render("Your BARZ AI password was changed", [
        { text: `Your password was changed at ${message.data.changed_at} (UTC).` },
        {
          text: "If this wasn't you, reset your password now:",
          link: { label: "Reset password", href: message.data.reset_request_url },
        },
      ]);
    case "account_deleted":
      return render("Your BARZ AI account is deleted", [
        {
          text: "Your BARZ AI account and everything in it are deleted. Thanks for making music with us.",
        },
      ]);
  }
}
