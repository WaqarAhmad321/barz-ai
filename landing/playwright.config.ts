import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
export const APP_URL = "http://localhost:5173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next start --port ${String(PORT)}`,
    port: PORT,
    reuseExistingServer: true,
    env: { NEXT_PUBLIC_APP_URL: APP_URL },
  },
});
