import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import type { ClientSession, Connection } from "mongoose";
import { API_BASE_PATH } from "@barz/shared";
import type { AppConfig } from "./config.js";
import type { Clock } from "./core/clock.js";
import { withTransaction } from "./core/db/transaction.js";
import {
  createEmailService,
  registerSendEmail,
  type EmailService,
} from "./core/email/email.service.js";
import type { Mailer } from "./core/email/mailer.js";
import type { LyricEngine } from "./core/engine.js";
import { CLEANUP_SCHEDULE, registerCleanupStorage } from "./core/files/cleanup.js";
import { createFilesRepository } from "./core/files/files.repository.js";
import { createFilesRouter } from "./core/files/files.routes.js";
import { createFilesService, type FilesService } from "./core/files/files.service.js";
import { createHealthRouter } from "./core/health/health.routes.js";
import { JSON_CONTENT_TYPES, requireKnownContentType } from "./core/http/content-type.js";
import { createIntegrationsRouter } from "./core/http/integration-token.js";
import { requireAppOrigin } from "./core/http/origin-check.js";
import { errorHandler, notFoundHandler } from "./core/http/problem.js";
import { loadSession, requireVerifiedUser, type SessionLoader } from "./core/http/session.js";
import type { AiClient } from "./core/integrations/ai.js";
import {
  createAudioFaults,
  withAudioFaults,
  type AudioFaults,
} from "./core/integrations/audio-faults.js";
import { createAudioFaultsRouter } from "./core/integrations/audio-faults.routes.js";
import type { AudioClient } from "./core/integrations/audio-service.js";
import { createIntegrationEvents, type IntegrationEvents } from "./core/integrations/events.js";
import { createJobsRepository } from "./core/jobs/jobs.repository.js";
import { createJobsRouter } from "./core/jobs/jobs.routes.js";
import { createJobQueue, type JobQueue, type JobQueueTimings } from "./core/jobs/queue.js";
import { createHttpLogger, type Logger } from "./core/logger.js";
import {
  fetchMedia,
  realDownloadNetwork,
  safeDownload,
  type DownloadedFile,
  type DownloadNetwork,
  type MediaFetchOptions,
  type SafeDownloadOptions,
} from "./core/net/download.js";
import { createLimits, type Limits } from "./core/rate-limit/limits.js";
import {
  createRateLimitFactory,
  generalRateLimit,
  type RateLimitFactory,
} from "./core/rate-limit/rate-limit.middleware.js";
import { createRateLimitStore } from "./core/rate-limit/rate-limit.store.js";
import { createSeedRegistry, type Seeder, type SeedRun } from "./core/seed.js";
import type { Storage } from "./core/storage/storage.js";
import { createModuleRouters, type ModuleRouters } from "./modules/index.js";

const JSON_BODY_LIMIT = "256kb";
const CORS_PREFLIGHT_MAX_AGE_SECONDS = 600;
const CORS_EXPOSED_HEADERS = [
  "Location",
  "X-Request-Id",
  "Retry-After",
  "RateLimit",
  "RateLimit-Policy",
  "Content-Range",
  "Accept-Ranges",
];

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  db: Connection;
  storage: Storage;
  mailer: Mailer;
  ai: AiClient;
  audio: AudioClient;
  clock: Clock;
  engine: LyricEngine;
  // The safe downloader's DNS and HTTPS edge; tests pass a fake, production the real one.
  network?: DownloadNetwork;
}

export interface Downloads {
  safeDownload(link: string, options: SafeDownloadOptions): Promise<DownloadedFile>;
  fetchMedia(link: string, options: MediaFetchOptions): Promise<DownloadedFile>;
}

// What modules build on. Each module's factory takes this and returns its routers and handlers.
export interface CoreServices {
  config: AppConfig;
  logger: Logger;
  db: Connection;
  clock: Clock;
  engine: LyricEngine;
  storage: Storage;
  mailer: Mailer;
  files: FilesService;
  jobs: JobQueue;
  email: EmailService;
  limits: Limits;
  rateLimit: RateLimitFactory;
  ai: AiClient;
  audio: AudioClient;
  events: IntegrationEvents;
  downloads: Downloads;
  withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T>;
  onStart(task: () => Promise<void>): void;
  addSeeder(module: string, seeder: Seeder): void;
}

// The session loader is auth's (AuthModule.sessionLoader); the test harness can sign artists in
// through its own loader and mounts test routes until the modules that own those routes exist.
export interface AppHooks {
  sessionLoader?: SessionLoader;
  mountRoutes?: (router: Router, core: CoreServices) => void;
  jobTimings?: Partial<JobQueueTimings>;
  random?: () => number;
}

export interface App {
  http: Express;
  core: CoreServices;
  start(): Promise<void>;
  beginShutdown(): void;
  stopJobs(graceMs: number): Promise<void>;
  seed(): Promise<SeedRun>;
}

interface ApiRouterContext {
  core: CoreServices;
  deps: AppDeps;
  modules: ModuleRouters;
  audioFaults: AudioFaults | null;
  hooks: AppHooks;
  isShuttingDown: () => boolean;
}

function createApiRouter(ctx: ApiRouterContext): Router {
  const { core, deps, modules } = ctx;
  const api = Router();
  api.use(createHealthRouter({ ...deps, audio: core.audio, isShuttingDown: ctx.isShuttingDown }));
  api.use(modules.auth);
  if (ctx.audioFaults !== null) {
    api.use(createAudioFaultsRouter(ctx.audioFaults));
  }
  api.use(requireVerifiedUser);
  api.use(modules.studio);
  api.use(createFilesRouter(core.files));
  api.use(createJobsRouter(core.jobs));
  ctx.hooks.mountRoutes?.(api, core);
  return api;
}

export function createApp(deps: AppDeps, hooks: AppHooks = {}): App {
  const { config, logger, db, clock } = deps;
  const lifecycle = { shuttingDown: false };
  const startTasks: (() => Promise<void>)[] = [];
  const seeds = createSeedRegistry();

  const jobsRepository = createJobsRepository(db);
  const filesRepository = createFilesRepository(db);
  const jobs = createJobQueue({
    repository: jobsRepository,
    clock,
    logger,
    concurrency: config.jobs.concurrency,
    pollIntervalMs: config.jobs.pollIntervalMs,
    ...(hooks.jobTimings === undefined ? {} : { timings: hooks.jobTimings }),
    ...(hooks.random === undefined ? {} : { random: hooks.random }),
  });
  const files = createFilesService({
    repository: filesRepository,
    storage: deps.storage,
    clock,
    logger,
    quotaBytes: config.storage.quotaBytes,
  });
  const rateLimitStore = createRateLimitStore(db, clock);
  const audioFaults = config.audio.faultInjection ? createAudioFaults() : null;
  const network = deps.network ?? realDownloadNetwork;
  const core: CoreServices = {
    config,
    logger,
    db,
    clock,
    engine: deps.engine,
    storage: deps.storage,
    mailer: deps.mailer,
    files,
    jobs,
    email: createEmailService(jobs),
    limits: createLimits(rateLimitStore, clock),
    rateLimit: createRateLimitFactory(rateLimitStore, clock),
    ai: deps.ai,
    audio: audioFaults === null ? deps.audio : withAudioFaults(deps.audio, audioFaults),
    events: createIntegrationEvents({ jobs, logger, target: config.integrations.events }),
    downloads: {
      safeDownload: (link, options) =>
        safeDownload({ storage: deps.storage, network }, link, options),
      fetchMedia: (link, options) => fetchMedia({ storage: deps.storage }, link, options),
    },
    withTransaction: (fn) => withTransaction(db, fn),
    onStart(task) {
      startTasks.push(task);
    },
    addSeeder(module, seeder) {
      seeds.add(module, seeder);
    },
  };
  registerSendEmail(jobs, deps.mailer);
  registerCleanupStorage(jobs, {
    storage: deps.storage,
    files: filesRepository,
    jobs: jobsRepository,
    clock,
    sweepOrphans: config.storage.sweepOrphans,
  });
  const modules = createModuleRouters(core);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.http.trustProxyHops);
  app.use(createHttpLogger(logger));
  app.use(helmet({ referrerPolicy: { policy: "no-referrer" } }));
  app.use(
    `${API_BASE_PATH}/integrations`,
    createIntegrationsRouter(
      { available: config.whatsapp.enabled, token: config.integrations.token },
      modules.integrations,
    ),
  );
  app.use(
    cors({
      origin: [config.http.appOrigin],
      credentials: true,
      maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
      exposedHeaders: CORS_EXPOSED_HEADERS,
    }),
  );
  app.use(requireAppOrigin(config.http.appOrigin));
  app.use(requireKnownContentType);
  app.use(express.json({ limit: JSON_BODY_LIMIT, type: [...JSON_CONTENT_TYPES], inflate: false }));
  app.use(loadSession(hooks.sessionLoader ?? modules.sessionLoader));
  app.use(generalRateLimit(core.rateLimit));
  app.use(
    API_BASE_PATH,
    createApiRouter({
      core,
      deps,
      modules,
      audioFaults,
      hooks,
      isShuttingDown: () => lifecycle.shuttingDown,
    }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return {
    http: app,
    core,
    async start() {
      const unhandled = jobs.typesWithoutHandler();
      if (unhandled.length > 0) {
        logger.info({ job_types: unhandled }, "job types without a handler here are never claimed");
      }
      await jobs.recoverExpiredLeases();
      await jobs.schedule("cleanup_storage", CLEANUP_SCHEDULE);
      for (const task of startTasks) {
        await task();
      }
      if (config.jobs.workerEnabled) {
        jobs.start();
      }
    },
    beginShutdown() {
      lifecycle.shuttingDown = true;
    },
    stopJobs(graceMs) {
      return jobs.stop(graceMs);
    },
    seed() {
      return seeds.run();
    },
  };
}
