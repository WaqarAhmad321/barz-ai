import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./config.js";

const AUDIO_TOKEN = "a".repeat(32);

const VALID_ENV = {
  NODE_ENV: "development",
  APP_ORIGIN: "http://localhost:5173",
  MONGODB_URI: "mongodb://localhost:27017/barz?directConnection=true",
  STORAGE_DIR: "/data/storage",
  MAIL_FROM: "BARZ AI <no-reply@barz.example>",
  AUDIO_SERVICE_URL: "http://localhost:8100",
  AUDIO_SERVICE_TOKEN: AUDIO_TOKEN,
};

const PRODUCTION_ENV = {
  ...VALID_ENV,
  NODE_ENV: "production",
  APP_ORIGIN: "https://app.barz.example",
  SMTP_HOST: "smtp.barz.example",
  SMTP_USER: "mailer",
  SMTP_PASSWORD: "smtp-password",
};

function problemsOf(env: Record<string, string | undefined>): readonly string[] {
  try {
    parseConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.problems;
    }
    throw error;
  }
  return [];
}

describe("parseConfig", () => {
  it("parses a complete environment and applies the defaults", () => {
    expect(parseConfig(VALID_ENV)).toEqual({
      env: "development",
      appVersion: "dev",
      logLevel: "info",
      http: {
        host: "127.0.0.1",
        port: 3000,
        appOrigin: "http://localhost:5173",
        secureCookies: false,
        trustProxyHops: 0,
      },
      mongodb: { uri: "mongodb://localhost:27017/barz?directConnection=true" },
      storage: { dir: "/data/storage", quotaBytes: 2_147_483_648, sweepOrphans: true },
      mail: {
        transport: "file",
        from: "BARZ AI <no-reply@barz.example>",
        dir: ".data/mail",
        smtp: null,
      },
      ai: {
        provider: "anthropic",
        apiKey: null,
        model: "claude-sonnet-5-5",
        timeoutMs: 60_000,
        dailyBudgetUsd: 1,
        monthlyBudgetUsd: 100,
      },
      audio: {
        url: "http://localhost:8100",
        token: AUDIO_TOKEN,
        timeoutMs: 120_000,
        faultInjection: false,
      },
      jobs: { workerEnabled: true, concurrency: 4, pollIntervalMs: 1_000 },
      mix: { renderConcurrency: 2 },
      whatsapp: { enabled: false, botNumber: null },
      integrations: { token: null },
      shutdownTimeoutMs: 25_000,
    });
  });

  it("uses test defaults: silent logs and no job worker", () => {
    const config = parseConfig({ ...VALID_ENV, NODE_ENV: "test" });
    expect(config.logLevel).toBe("silent");
    expect(config.jobs.workerEnabled).toBe(false);
  });

  it("parses production with https, SMTP and secure cookies", () => {
    const config = parseConfig(PRODUCTION_ENV);
    expect(config.http.secureCookies).toBe(true);
    expect(config.mail.transport).toBe("smtp");
    expect(config.mail.smtp).toEqual({
      host: "smtp.barz.example",
      port: 587,
      secure: false,
      user: "mailer",
      password: "smtp-password",
    });
  });

  it.each([
    "APP_ORIGIN",
    "MONGODB_URI",
    "STORAGE_DIR",
    "MAIL_FROM",
    "AUDIO_SERVICE_URL",
    "AUDIO_SERVICE_TOKEN",
  ])("names a missing %s without printing any value", (name) => {
    const problems = problemsOf({ ...VALID_ENV, [name]: undefined });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${name}: `));
    expect(problems.join("\n")).not.toContain(AUDIO_TOKEN);
  });

  it("treats an empty value as unset", () => {
    expect(problemsOf({ ...VALID_ENV, APP_ORIGIN: "" })[0]).toMatch(/^APP_ORIGIN: /);
    expect(parseConfig({ ...VALID_ENV, ANTHROPIC_API_KEY: "" }).ai.apiKey).toBeNull();
  });

  it.each(["*", "http://localhost:5173/", "localhost:5173", "ftp://files.example"])(
    "rejects APP_ORIGIN=%j",
    (value) => {
      expect(problemsOf({ ...VALID_ENV, APP_ORIGIN: value })[0]).toMatch(/^APP_ORIGIN: /);
    },
  );

  it.each([
    "mongodb://localhost:27017/?directConnection=true",
    "mongodb://localhost:27017",
    "postgres://localhost/barz",
  ])("rejects MONGODB_URI=%j (the database name belongs in the path)", (value) => {
    expect(problemsOf({ ...VALID_ENV, MONGODB_URI: value })[0]).toMatch(/^MONGODB_URI: /);
  });

  it("parses booleans strictly", () => {
    expect(parseConfig({ ...VALID_ENV, JOB_WORKER_ENABLED: "false" }).jobs.workerEnabled).toBe(
      false,
    );
    for (const value of ["0", "no", "False", "yes"]) {
      expect(problemsOf({ ...VALID_ENV, JOB_WORKER_ENABLED: value })[0]).toMatch(
        /^JOB_WORKER_ENABLED: /,
      );
    }
  });

  it.each([
    ["PORT", "0"],
    ["PORT", "3000abc"],
    ["TRUST_PROXY_HOPS", "4"],
    ["AUDIO_SERVICE_TOKEN", "short"],
    ["ANTHROPIC_API_KEY", "sk-wrong"],
    ["AI_MODEL", "claude-haiku"],
    ["STORAGE_QUOTA_BYTES", "1024"],
  ])("rejects %s=%j", (name, value) => {
    expect(problemsOf({ ...VALID_ENV, [name]: value })[0]).toMatch(new RegExp(`^${name}: `));
  });

  it("names each missing SMTP variable when only some are set, and allows none", () => {
    expect(
      problemsOf({ ...VALID_ENV, SMTP_HOST: "smtp.barz.example" }).map((p) => p.split(":")[0]),
    ).toEqual(["SMTP_USER", "SMTP_PASSWORD"]);
    expect(parseConfig(VALID_ENV).mail.smtp).toBeNull();
  });

  it.each([
    ["APP_ORIGIN", "http://app.barz.example"],
    ["AI_PROVIDER", "stub"],
    ["AUDIO_FAULT_INJECTION", "true"],
    ["MAIL_TRANSPORT", "file"],
  ])("refuses %s=%j in production", (name, value) => {
    expect(problemsOf({ ...PRODUCTION_ENV, [name]: value })).toEqual([
      expect.stringMatching(new RegExp(`^${name}: `)),
    ]);
  });

  it("turns WhatsApp on only with an integration token of 32 characters or more", () => {
    const token = "t".repeat(32);
    expect(problemsOf({ ...VALID_ENV, WHATSAPP_ENABLED: "true" })).toEqual([
      "INTEGRATION_TOKEN: Required when WHATSAPP_ENABLED is true.",
    ]);
    expect(
      problemsOf({ ...VALID_ENV, WHATSAPP_ENABLED: "true", INTEGRATION_TOKEN: "short" })[0],
    ).toMatch(/^INTEGRATION_TOKEN: /);
    const config = parseConfig({
      ...VALID_ENV,
      WHATSAPP_ENABLED: "true",
      INTEGRATION_TOKEN: token,
      WHATSAPP_BOT_NUMBER: "+923001234567",
    });
    expect(config.whatsapp).toEqual({ enabled: true, botNumber: "+923001234567" });
    expect(config.integrations.token).toBe(token);
  });

  it("names a bad WhatsApp setting without echoing its value", () => {
    const problems = problemsOf({ ...VALID_ENV, WHATSAPP_BOT_NUMBER: "0300-1234567" });
    expect(problems).toEqual([expect.stringMatching(/^WHATSAPP_BOT_NUMBER: /)]);
    expect(problems.join()).not.toContain("0300-1234567");
  });
});
