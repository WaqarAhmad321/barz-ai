import { Router } from "express";
import type { CoreServices } from "../app.js";
import type { SessionLoader } from "../core/http/session.js";
import { createAiRouter } from "./ai/ai.routes.js";
import { createAnalysisRouter } from "./analysis/analysis.routes.js";
import { createAuthModule } from "./auth/auth.routes.js";
import { createBeatsRouter } from "./beats/beats.routes.js";
import { createDashboardRouter } from "./dashboard/dashboard.routes.js";
import { createIdeasRouter } from "./ideas/ideas.routes.js";
import { createMixRouter } from "./mix/mix.routes.js";
import { createProfileRouter } from "./profile/profile.routes.js";
import { createRecordingsRouter } from "./recordings/recordings.routes.js";
import { createSongsRouter } from "./songs/songs.routes.js";
import { createStemsRouter } from "./stems/stems.routes.js";
import { createWhatsappModule } from "./whatsapp/whatsapp.routes.js";

export type ModuleRouterFactory = (core: CoreServices) => Router;

export interface AuthModule {
  router: Router;
  sessionLoader: SessionLoader;
}

export type AuthModuleFactory = (core: CoreServices) => AuthModule;

export interface ModuleRouters {
  auth: Router;
  studio: Router;
  // Routes other services call with the integration token, mounted under /integrations.
  integrations: Router;
  sessionLoader: SessionLoader;
}

// Every studio router shares one root, so a bare router.use() runs on every studio request:
// scope middleware per route or under a prefix only that module serves.
const STUDIO_ROUTERS: readonly ModuleRouterFactory[] = [
  createProfileRouter,
  createSongsRouter,
  createDashboardRouter,
  createIdeasRouter,
  createAiRouter,
  createBeatsRouter,
  createRecordingsRouter,
  createAnalysisRouter,
  createMixRouter,
  createStemsRouter,
];

// Auth first: the others build on its users, and seeders run in this order.
export function createModuleRouters(core: CoreServices): ModuleRouters {
  const auth = createAuthModule(core);
  const studio = Router();
  for (const create of STUDIO_ROUTERS) {
    studio.use(create(core));
  }
  const whatsapp = createWhatsappModule(core);
  studio.use(whatsapp.router);
  return {
    auth: auth.router,
    studio,
    integrations: whatsapp.integrations,
    sessionLoader: auth.sessionLoader,
  };
}
