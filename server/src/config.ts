import { z } from "zod";
import { AI_PROVIDERS, type AiProvider } from "@barz/shared";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const NODE_ENVS = ["development", "test", "production"] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const AI_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"] as const;
export type AiModel = (typeof AI_MODELS)[number];

const MAIL_TRANSPORTS = ["smtp", "file"] as const;

const STEMS_BACKENDS = ["local", "remote"] as const;
export type StemsBackend = (typeof STEMS_BACKENDS)[number];
export type MailTransport = (typeof MAIL_TRANSPORTS)[number];

const MIN_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024;
const DEFAULT_STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
const MIN_AUDIO_TOKEN_LENGTH = 32;
const MIN_INTEGRATION_TOKEN_LENGTH = 32;
const BYTES_PER_MIB = 1024 * 1024;
const DEFAULT_BEAT_IMPORT_MAX_MB = 50;
const BEAT_IMPORT_MAX_MB_CEILING = 120;
const DEFAULT_STEMS_MAX_SECONDS = 360;
// The audio service refuses a split cap above 15 minutes.
const STEMS_MAX_SECONDS_CEILING = 900;

const booleanString = z
  .enum(["true", "false"], { error: "Must be true or false." })
  .transform((value) => value === "true");

function wholeNumber(min: number, max: number) {
  return z
    .string()
    .regex(/^\d+$/, "Must be a whole number.")
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
}

function decimal(min: number, max: number) {
  return z
    .string()
    .regex(/^\d+(\.\d+)?$/, "Must be a number such as 1.50.")
    .transform(Number)
    .pipe(z.number().min(min).max(max));
}

const host = z.string().regex(/^[A-Za-z0-9.:-]{1,253}$/, "Must be an IP address or a hostname.");

const origin = z.string().refine((value) => {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
}, "Must be an origin such as https://app.example.com, with no path or trailing slash.");

const httpUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:";
}, "Must be an http:// or https:// URL.");

const e164 = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, "Must be an E.164 phone number such as +923001234567.");

const mongodbUri = z
  .string()
  .regex(
    /^mongodb(\+srv)?:\/\/[^/\s]+\/[A-Za-z0-9_-]{1,63}(\?\S*)?$/,
    "Must be a mongodb:// or mongodb+srv:// connection string with the database name in its path.",
  );

const mailAddress = z
  .string()
  .regex(
    /^(?:[^<>\r\n]{1,100} <[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/,
    "Must be an address or Name <address>.",
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(NODE_ENVS).default("development"),
    HOST: host.default("127.0.0.1"),
    PORT: wholeNumber(1, 65_535).default(3000),
    APP_ORIGIN: origin,
    APP_VERSION: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,64}$/, "Must be 1-64 letters, digits, dots, dashes or underscores.")
      .default("dev"),
    TRUST_PROXY_HOPS: wholeNumber(0, 3).default(0),
    LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
    MONGODB_URI: mongodbUri,
    STORAGE_DIR: z.string().min(1),
    STORAGE_QUOTA_BYTES: wholeNumber(MIN_STORAGE_QUOTA_BYTES, Number.MAX_SAFE_INTEGER).default(
      DEFAULT_STORAGE_QUOTA_BYTES,
    ),
    STORAGE_ORPHAN_SWEEP: booleanString.default(true),
    MAIL_TRANSPORT: z.enum(MAIL_TRANSPORTS).optional(),
    MAIL_FROM: mailAddress,
    MAIL_DIR: z.string().min(1).default(".data/mail"),
    SMTP_HOST: host.optional(),
    SMTP_PORT: wholeNumber(1, 65_535).default(587),
    SMTP_SECURE: booleanString.default(false),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    AI_PROVIDER: z.enum(AI_PROVIDERS).default("anthropic"),
    ANTHROPIC_API_KEY: z.string().startsWith("sk-ant-", "Must start with sk-ant-.").optional(),
    AI_MODEL: z.enum(AI_MODELS).default("claude-sonnet-5-5"),
    AI_TIMEOUT_MS: wholeNumber(5_000, 600_000).default(60_000),
    AI_JUDGE_MODEL: z.enum(AI_MODELS).default("claude-opus-5-5"),
    AI_WRITER_TIMEOUT_MS: wholeNumber(1_000, 600_000).default(120_000),
    AUDIO_SERVICE_URL: httpUrl,
    AUDIO_SERVICE_TOKEN: z
      .string()
      .min(MIN_AUDIO_TOKEN_LENGTH, `Must be at least ${MIN_AUDIO_TOKEN_LENGTH} characters.`),
    AUDIO_SERVICE_TIMEOUT_MS: wholeNumber(1_000, 900_000).default(120_000),
    AUDIO_FAULT_INJECTION: booleanString.default(false),
    JOB_WORKER_ENABLED: booleanString.optional(),
    JOB_WORKER_CONCURRENCY: wholeNumber(1, 32).default(4),
    JOB_POLL_INTERVAL_MS: wholeNumber(100, 60_000).default(1_000),
    SHUTDOWN_TIMEOUT_MS: wholeNumber(1_000, 120_000).default(25_000),
    AI_DAILY_BUDGET_USD: decimal(0.01, 100).default(1),
    AI_MONTHLY_BUDGET_USD: decimal(1, 100_000).default(100),
    MIX_RENDER_CONCURRENCY: wholeNumber(1, 8).default(2),
    WHATSAPP_ENABLED: booleanString.default(false),
    INTEGRATION_TOKEN: z
      .string()
      .min(
        MIN_INTEGRATION_TOKEN_LENGTH,
        `Must be at least ${MIN_INTEGRATION_TOKEN_LENGTH} characters.`,
      )
      .optional(),
    WHATSAPP_BOT_NUMBER: e164.optional(),
    WHATSAPP_MEDIA_ORIGIN: origin.optional(),
    WAHA_API_KEY: z.string().min(1).optional(),
    N8N_EVENTS_URL: httpUrl.optional(),
    N8N_EVENTS_TOKEN: z
      .string()
      .min(
        MIN_INTEGRATION_TOKEN_LENGTH,
        `Must be at least ${MIN_INTEGRATION_TOKEN_LENGTH} characters.`,
      )
      .optional(),
    BEAT_IMPORT_YOUTUBE: booleanString.default(false),
    BEAT_IMPORT_MAX_MB: wholeNumber(1, BEAT_IMPORT_MAX_MB_CEILING).default(
      DEFAULT_BEAT_IMPORT_MAX_MB,
    ),
    STEMS_ENABLED: booleanString.default(true),
    STEMS_BACKEND: z.enum(STEMS_BACKENDS).default("local"),
    STEMS_MAX_SECONDS: wholeNumber(1, STEMS_MAX_SECONDS_CEILING).default(DEFAULT_STEMS_MAX_SECONDS),
  })
  .superRefine((env, ctx) => {
    const smtp = {
      SMTP_HOST: env.SMTP_HOST,
      SMTP_USER: env.SMTP_USER,
      SMTP_PASSWORD: env.SMTP_PASSWORD,
    };
    const smtpMissing = Object.entries(smtp).filter(([, value]) => value === undefined);
    if (smtpMissing.length > 0 && smtpMissing.length < Object.keys(smtp).length) {
      for (const [name] of smtpMissing) {
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: "Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD together, or none of them.",
        });
      }
    }
    if (env.WHATSAPP_ENABLED && env.INTEGRATION_TOKEN === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["INTEGRATION_TOKEN"],
        message: "Required when WHATSAPP_ENABLED is true.",
      });
    }
    if ((env.N8N_EVENTS_URL === undefined) !== (env.N8N_EVENTS_TOKEN === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [env.N8N_EVENTS_URL === undefined ? "N8N_EVENTS_URL" : "N8N_EVENTS_TOKEN"],
        message: "Set N8N_EVENTS_URL and N8N_EVENTS_TOKEN together, or neither.",
      });
    }
    if (env.NODE_ENV !== "production") {
      return;
    }
    const refused: [string, boolean, string][] = [
      ["APP_ORIGIN", !env.APP_ORIGIN.startsWith("https://"), "Must use https in production."],
      ["AI_PROVIDER", env.AI_PROVIDER === "stub", "The stub is refused in production."],
      ["AUDIO_FAULT_INJECTION", env.AUDIO_FAULT_INJECTION, "Must be false in production."],
      [
        "MAIL_TRANSPORT",
        env.MAIL_TRANSPORT === "file",
        "The file transport is refused in production.",
      ],
    ];
    for (const [name, isRefused, message] of refused) {
      if (isRefused) {
        ctx.addIssue({ code: "custom", path: [name], message });
      }
    }
  });

type ParsedEnv = z.infer<typeof envSchema>;

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
}

export interface AppConfig {
  env: NodeEnv;
  appVersion: string;
  logLevel: LogLevel;
  http: {
    host: string;
    port: number;
    appOrigin: string;
    secureCookies: boolean;
    trustProxyHops: number;
  };
  mongodb: { uri: string };
  storage: { dir: string; quotaBytes: number; sweepOrphans: boolean };
  mail: { transport: MailTransport; from: string; dir: string; smtp: SmtpConfig | null };
  ai: {
    provider: AiProvider;
    apiKey: string | null;
    model: AiModel;
    timeoutMs: number;
    judgeModel: AiModel;
    writerTimeoutMs: number;
    dailyBudgetUsd: number;
    monthlyBudgetUsd: number;
  };
  audio: { url: string; token: string; timeoutMs: number; faultInjection: boolean };
  jobs: { workerEnabled: boolean; concurrency: number; pollIntervalMs: number };
  mix: { renderConcurrency: number };
  whatsapp: {
    enabled: boolean;
    botNumber: string | null;
    mediaOrigin: string | null;
    wahaApiKey: string | null;
  };
  integrations: { token: string | null; events: { url: string; token: string } | null };
  beats: { importYoutube: boolean; importMaxBytes: number };
  stems: { enabled: boolean; backend: StemsBackend; maxSeconds: number };
  shutdownTimeoutMs: number;
}

function smtpConfig(env: ParsedEnv): SmtpConfig | null {
  if (
    env.SMTP_HOST === undefined ||
    env.SMTP_USER === undefined ||
    env.SMTP_PASSWORD === undefined
  ) {
    return null;
  }
  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
  };
}

function toAppConfig(env: ParsedEnv): AppConfig {
  const isTest = env.NODE_ENV === "test";
  return {
    env: env.NODE_ENV,
    appVersion: env.APP_VERSION,
    logLevel: env.LOG_LEVEL ?? (isTest ? "silent" : "info"),
    http: {
      host: env.HOST,
      port: env.PORT,
      appOrigin: env.APP_ORIGIN,
      secureCookies: env.APP_ORIGIN.startsWith("https://"),
      trustProxyHops: env.TRUST_PROXY_HOPS,
    },
    mongodb: { uri: env.MONGODB_URI },
    storage: {
      dir: env.STORAGE_DIR,
      quotaBytes: env.STORAGE_QUOTA_BYTES,
      sweepOrphans: env.STORAGE_ORPHAN_SWEEP,
    },
    mail: {
      transport: env.MAIL_TRANSPORT ?? (env.NODE_ENV === "production" ? "smtp" : "file"),
      from: env.MAIL_FROM,
      dir: env.MAIL_DIR,
      smtp: smtpConfig(env),
    },
    ai: {
      provider: env.AI_PROVIDER,
      apiKey: env.ANTHROPIC_API_KEY ?? null,
      model: env.AI_MODEL,
      timeoutMs: env.AI_TIMEOUT_MS,
      judgeModel: env.AI_JUDGE_MODEL,
      writerTimeoutMs: env.AI_WRITER_TIMEOUT_MS,
      dailyBudgetUsd: env.AI_DAILY_BUDGET_USD,
      monthlyBudgetUsd: env.AI_MONTHLY_BUDGET_USD,
    },
    audio: {
      url: env.AUDIO_SERVICE_URL,
      token: env.AUDIO_SERVICE_TOKEN,
      timeoutMs: env.AUDIO_SERVICE_TIMEOUT_MS,
      faultInjection: env.AUDIO_FAULT_INJECTION,
    },
    jobs: {
      workerEnabled: env.JOB_WORKER_ENABLED ?? !isTest,
      concurrency: env.JOB_WORKER_CONCURRENCY,
      pollIntervalMs: env.JOB_POLL_INTERVAL_MS,
    },
    mix: { renderConcurrency: env.MIX_RENDER_CONCURRENCY },
    whatsapp: {
      enabled: env.WHATSAPP_ENABLED,
      botNumber: env.WHATSAPP_BOT_NUMBER ?? null,
      mediaOrigin: env.WHATSAPP_MEDIA_ORIGIN ?? null,
      wahaApiKey: env.WAHA_API_KEY ?? null,
    },
    integrations: {
      token: env.INTEGRATION_TOKEN ?? null,
      events:
        env.N8N_EVENTS_URL === undefined || env.N8N_EVENTS_TOKEN === undefined
          ? null
          : { url: env.N8N_EVENTS_URL, token: env.N8N_EVENTS_TOKEN },
    },
    beats: {
      importYoutube: env.BEAT_IMPORT_YOUTUBE,
      importMaxBytes: env.BEAT_IMPORT_MAX_MB * BYTES_PER_MIB,
    },
    stems: {
      enabled: env.STEMS_ENABLED,
      backend: env.STEMS_BACKEND,
      maxSeconds: env.STEMS_MAX_SECONDS,
    },
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  };
}

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid configuration: ${problems.join("; ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

function withoutEmptyValues(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const set: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && value !== "") {
      set[name] = value;
    }
  }
  return set;
}

export function parseConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  const result = envSchema.safeParse(withoutEmptyValues(env));
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return toAppConfig(result.data);
}

export function loadConfigOrExit(): AppConfig {
  try {
    return parseConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    process.stderr.write(
      `Invalid configuration. Fix these environment variables (see .env.example):\n${error.problems.map((problem) => `  ${problem}`).join("\n")}\n`,
    );
    process.exit(1);
  }
}
