import { Router } from "express";
import type { AppDeps } from "../app.js";
import { createAiRouter } from "./ai/ai.routes.js";
import { createAnalysisRouter } from "./analysis/analysis.routes.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import { createBeatsRouter } from "./beats/beats.routes.js";
import { createDashboardRouter } from "./dashboard/dashboard.routes.js";
import { createMixRouter } from "./mix/mix.routes.js";
import { createProfileRouter } from "./profile/profile.routes.js";
import { createRecordingsRouter } from "./recordings/recordings.routes.js";
import { createSongsRouter } from "./songs/songs.routes.js";

export type ModuleRouterFactory = (deps: AppDeps) => Router;

export interface ModuleRouters {
  auth: Router;
  studio: Router;
}

// Every studio router shares one root, so a bare router.use() runs on every studio request:
// scope middleware per route or under a prefix only that module serves.
const STUDIO_ROUTERS: readonly ModuleRouterFactory[] = [
  createProfileRouter,
  createSongsRouter,
  createDashboardRouter,
  createAiRouter,
  createBeatsRouter,
  createRecordingsRouter,
  createAnalysisRouter,
  createMixRouter,
];

export function createModuleRouters(deps: AppDeps): ModuleRouters {
  const studio = Router();
  for (const create of STUDIO_ROUTERS) {
    studio.use(create(deps));
  }
  return { auth: createAuthRouter(deps), studio };
}
