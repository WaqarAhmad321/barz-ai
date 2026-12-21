import path from "node:path";
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
// A worktree runs its own stack beside another checkout's with E2E_APP_PORT and E2E_API_PORT.
const APP_PORT = process.env.E2E_APP_PORT ?? "5173";
const APP_URL = `http://localhost:${APP_PORT}`;
const API_PORT = process.env.E2E_API_PORT ?? "3000";
const isCi = process.env.CI === "true";
// CI and docker-compose.e2e.yml already serve the studio and the API from their images; with this
// flag the journeys run against that stack and nothing is started.
const reuseRunningStack = process.env.E2E_REUSE_STACK === "true";

function devServers(): NonNullable<PlaywrightTestConfig["webServer"]> {
  const audioServiceToken = process.env.AUDIO_SERVICE_TOKEN;
  if (audioServiceToken === undefined || audioServiceToken === "") {
    throw new Error(
      "Set AUDIO_SERVICE_TOKEN to the value docker compose was started with before running pnpm e2e.",
    );
  }

  // The e2e stack's settings (core section 6.1): the AI stub, the file mail transport and audio
  // fault injection, against the compose MongoDB and audio service, on a database of its own.
  const serverEnv = {
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: API_PORT,
    APP_ORIGIN: APP_URL,
    MONGODB_URI: "mongodb://localhost:27017/barz_e2e?directConnection=true",
    STORAGE_DIR: path.join(REPO_ROOT, ".data", "storage"),
    STORAGE_ORPHAN_SWEEP: "false",
    MAIL_TRANSPORT: "file",
    MAIL_FROM: "BARZ AI <no-reply@barz.local>",
    MAIL_DIR: path.join(REPO_ROOT, ".data", "mail-e2e"),
    AI_PROVIDER: "stub",
    AUDIO_SERVICE_URL: "http://localhost:8100",
    AUDIO_SERVICE_TOKEN: audioServiceToken,
    AUDIO_FAULT_INJECTION: "true",
    LOG_LEVEL: "warn",
    TRUST_PROXY_HOPS: "1",
    WHATSAPP_ENABLED: "true",
    INTEGRATION_TOKEN: "e2e-integration-token-0123456789abcdef",
    WHATSAPP_BOT_NUMBER: "+923001234567",
  };

  return [
    {
      command:
        "pnpm --filter @barz/server migrate up && pnpm --filter @barz/server e2e:reset-limits && pnpm --filter @barz/server serve",
      cwd: REPO_ROOT,
      url: `http://127.0.0.1:${API_PORT}/api/v1/health`,
      env: serverEnv,
      reuseExistingServer: !isCi,
      timeout: 60_000,
      stdout: "pipe",
    },
    {
      command: `pnpm --filter @barz/client dev --port ${APP_PORT}`,
      cwd: REPO_ROOT,
      url: APP_URL,
      env: { PORT: API_PORT },
      reuseExistingServer: !isCi,
      timeout: 60_000,
    },
  ];
}

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(reuseRunningStack ? {} : { webServer: devServers() }),
});
