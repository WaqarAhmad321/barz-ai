import { z } from "zod";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const MAX_TRUST_PROXY_HOPS = 5;

const origin = z.string().refine((value) => {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
}, "Each origin must be scheme://host[:port] with no path or trailing slash.");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  PORT: z.coerce.number().int().min(1).max(65_535),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  MONGODB_URI: z
    .string()
    .regex(
      /^mongodb(\+srv)?:\/\/\S+$/,
      "Must be a mongodb:// or mongodb+srv:// connection string.",
    ),
  MONGODB_DB: z.string().regex(/^[A-Za-z0-9_-]{1,63}$/, "Must be a plain database name."),
  CORS_ORIGINS: z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    )
    .pipe(z.array(origin).min(1, "List at least one allowed origin.")),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(MAX_TRUST_PROXY_HOPS).default(0),
});

export interface MongoConfig {
  uri: string;
  dbName: string;
}

export interface AppConfig {
  env: "development" | "test" | "production";
  port: number;
  logLevel: LogLevel;
  mongodb: MongoConfig;
  http: {
    allowedOrigins: readonly string[];
    trustProxyHops: number;
  };
}

function toAppConfig(parsed: z.infer<typeof envSchema>): AppConfig {
  return {
    env: parsed.NODE_ENV,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    mongodb: { uri: parsed.MONGODB_URI, dbName: parsed.MONGODB_DB },
    http: { allowedOrigins: parsed.CORS_ORIGINS, trustProxyHops: parsed.TRUST_PROXY_HOPS },
  };
}

export function parseConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  return toAppConfig(envSchema.parse(env));
}

export function loadConfigOrExit(): AppConfig {
  const result = envSchema.safeParse(process.env);
  if (result.success) {
    return toAppConfig(result.data);
  }
  const problems = result.error.issues.map(
    (issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`,
  );
  process.stderr.write(
    `Invalid configuration. Fix these environment variables (see .env.example):\n${problems.join("\n")}\n`,
  );
  process.exit(1);
}
