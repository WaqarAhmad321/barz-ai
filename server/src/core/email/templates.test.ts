import { describe, expect, it } from "vitest";
import { escapeHtml, parseMailMessage, renderMail } from "./templates.js";

const VERIFY_URL = "https://app.barz.example/verify-email#token=abc123";

describe("mail templates", () => {
  it("puts the link in both the text and the HTML part", () => {
    const mail = renderMail(
      parseMailMessage("verify_email", { verify_url: VERIFY_URL, expires_in_hours: 24 }),
    );
    expect(mail.subject).toBe("Verify your email for BARZ AI");
    expect(mail.text).toContain(VERIFY_URL);
    expect(mail.text).toContain("24 hours");
    expect(mail.html).toContain(`href="${VERIFY_URL}"`);
  });

  it("escapes HTML in every value", () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
    );
    const mail = renderMail(
      parseMailMessage("reset_password", {
        reset_url: "https://app.barz.example/reset#token=<script>",
        expires_in_minutes: 30,
      }),
    );
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("refuses data that does not match the template", () => {
    expect(() => parseMailMessage("verify_email", { verify_url: "javascript:alert(1)" })).toThrow();
    expect(() => parseMailMessage("account_deleted", { extra: true })).toThrow();
  });

  it("renders every template", () => {
    const changed = renderMail(
      parseMailMessage("password_changed", {
        changed_at: "2026-11-26T10:00:00.000Z",
        reset_request_url: "https://app.barz.example/forgot-password",
      }),
    );
    expect(changed.text).toContain("2026-11-26T10:00:00.000Z");
    expect(
      renderMail(
        parseMailMessage("account_exists", {
          sign_in_url: "https://app.barz.example/sign-in",
          reset_request_url: "https://app.barz.example/forgot-password",
        }),
      ).text,
    ).toContain("/sign-in");
    expect(renderMail(parseMailMessage("account_deleted", {})).subject).toContain("deleted");
  });
});
