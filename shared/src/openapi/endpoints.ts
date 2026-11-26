import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { authEndpoints } from "../contracts/auth.js";
import { coreEndpoints } from "../contracts/core.js";
import { healthEndpoints } from "../contracts/health.js";

export const apiEndpoints: readonly RouteConfig[] = [
  ...healthEndpoints,
  ...coreEndpoints,
  ...authEndpoints,
];
