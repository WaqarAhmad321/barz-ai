import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_API_PORT = "4100";

export default defineConfig(({ mode }) => {
  const apiPort = loadEnv(mode, REPO_ROOT, "").PORT ?? DEFAULT_API_PORT;
  const apiProxy = { "/api": { target: `http://localhost:${apiPort}` } };
  return {
    plugins: [react(), tailwindcss()],
    envDir: REPO_ROOT,
    resolve: {
      alias: { "@": path.resolve(import.meta.dirname, "src") },
      conditions: ["@barz/source", ...defaultClientConditions],
    },
    server: { port: 5173, strictPort: true, proxy: apiProxy },
    preview: { port: 4173, strictPort: true, proxy: apiProxy },
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["./test/setup.ts"],
    },
  };
});
