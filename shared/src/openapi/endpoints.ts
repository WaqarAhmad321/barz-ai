import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { healthEndpoints } from "../contracts/health.js";

export const apiEndpoints: readonly RouteConfig[] = [...healthEndpoints];
