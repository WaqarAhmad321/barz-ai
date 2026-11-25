import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { PROBLEM_CONTENT_TYPE, problemDetails } from "./common.js";

export const healthStatus = z.object({ status: z.literal("ok") }).meta({ id: "HealthStatus" });
export type HealthStatus = z.infer<typeof healthStatus>;

export const readinessStatus = z
  .object({
    status: z.literal("ready"),
    checks: z.object({ mongo: z.literal("up") }),
  })
  .meta({ id: "ReadinessStatus" });
export type ReadinessStatus = z.infer<typeof readinessStatus>;

export const healthEndpoints: RouteConfig[] = [
  {
    method: "get",
    path: "/health",
    operationId: "getHealth",
    tags: ["health"],
    summary: "Liveness check",
    description: "Answers 200 while the API process is up. It does not check dependencies.",
    responses: {
      200: {
        description: "The API process is up.",
        content: { "application/json": { schema: healthStatus } },
      },
    },
  },
  {
    method: "get",
    path: "/health/ready",
    operationId: "getReadiness",
    tags: ["health"],
    summary: "Readiness check",
    description: "Pings MongoDB. Answers 503 when the database is unreachable.",
    responses: {
      200: {
        description: "Every dependency the API needs is reachable.",
        content: { "application/json": { schema: readinessStatus } },
      },
      503: {
        description: "A dependency is unreachable; `code` is `dependency_unavailable`.",
        content: { [PROBLEM_CONTENT_TYPE]: { schema: problemDetails } },
      },
    },
  },
];
