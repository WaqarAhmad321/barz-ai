import type { Connection } from "mongoose";
import type { HealthStatus, ReadinessStatus } from "@barz/shared";
import { pingDatabase } from "../db.js";
import { ServiceUnavailableError } from "../errors.js";

export function checkLiveness(): HealthStatus {
  return { status: "ok" };
}

export async function checkReadiness(db: Connection): Promise<ReadinessStatus> {
  try {
    await pingDatabase(db);
  } catch (error) {
    throw new ServiceUnavailableError("The database is not reachable. Try again shortly.", {
      code: "dependency_unavailable",
      cause: error,
    });
  }
  return { status: "ready", checks: { mongo: "up" } };
}
