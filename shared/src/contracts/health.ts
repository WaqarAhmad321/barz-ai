import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { problemDetails } from "./common.js";
import { endpoint, ok } from "./http.js";

export const AI_PROVIDERS = ["anthropic", "stub"] as const;
export const aiProvider = z.enum(AI_PROVIDERS);
export type AiProvider = z.infer<typeof aiProvider>;

export const healthStatus = z
  .object({
    status: z.literal("ok"),
    version: z.string().meta({ description: "The build id (APP_VERSION).", example: "dev" }),
    ai_provider: aiProvider,
  })
  .meta({ id: "HealthStatus" });
export type HealthStatus = z.infer<typeof healthStatus>;

export const READINESS_CHECK_NAMES = [
  "database",
  "storage",
  "migrations",
  "audio_service",
  "mail",
  "ai",
] as const;
export type ReadinessCheckName = (typeof READINESS_CHECK_NAMES)[number];

export const readinessCheckState = z
  .enum(["ok", "fail", "unconfigured"])
  .meta({ id: "ReadinessCheckState" });
export type ReadinessCheckState = z.infer<typeof readinessCheckState>;

export const readinessChecks = z
  .object({
    database: readinessCheckState,
    storage: readinessCheckState,
    migrations: readinessCheckState,
    audio_service: readinessCheckState,
    mail: readinessCheckState,
    ai: readinessCheckState,
  })
  .meta({ id: "ReadinessChecks" });
export type ReadinessChecks = z.infer<typeof readinessChecks>;

export const readinessStatus = z
  .object({
    status: z.enum(["ready", "degraded"]),
    checks: readinessChecks,
  })
  .meta({ id: "ReadinessStatus" });
export type ReadinessStatus = z.infer<typeof readinessStatus>;

export const notReadyProblem = problemDetails
  .extend({
    code: z.literal("not_ready"),
    checks: readinessChecks
      .optional()
      .meta({ description: "Every check's state; absent when the server is shutting down." }),
  })
  .meta({ id: "NotReadyProblem" });
export type NotReadyProblem = z.infer<typeof notReadyProblem>;

const HEALTH_METHODS = ["GET", "HEAD"] as const;

export const healthEndpoints: RouteConfig[] = [
  endpoint({
    module: "core",
    method: "get",
    path: "/health",
    operationId: "getHealth",
    summary: "Liveness check",
    description:
      "Answers 200 while the API process is up, with the build id and the AI provider. It checks no dependency. Anyone may call it.",
    access: "anyone",
    allowed_methods: HEALTH_METHODS,
    success: { 200: ok("The API process is up.", healthStatus) },
  }),
  endpoint({
    module: "core",
    method: "get",
    path: "/health/ready",
    operationId: "getReadiness",
    summary: "Readiness check",
    description:
      "Checks the database, storage, migrations and the audio service, and reports whether mail and the AI are configured. `degraded` means the instance still takes traffic (only the audio service is down, or mail or the AI is unconfigured). Anyone may call it.",
    access: "anyone",
    allowed_methods: HEALTH_METHODS,
    success: { 200: ok("Ready, or degraded but still serving.", readinessStatus) },
    errors: { 503: ["not_ready"] },
    problem_extensions: { 503: { checks: notReadyProblem.shape.checks } },
    error_notes: {
      503: "The database, storage or migrations check failed (named in `detail` and `checks`), or the server is shutting down.",
    },
  }),
];
