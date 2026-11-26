import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_API_PORT = "3000";
const BUILD_TARGET = ["es2022", "chrome120", "edge120", "firefox125", "safari17"];
const DATA_NOTICE = path.join(REPO_ROOT, "shared", "data", "NOTICE.md");
const DATA_NOTICE_FALLBACK = path.resolve(
  import.meta.dirname,
  "src/app/credits/notice-fallback.md",
);

const DATA_NOTICE_MODULE = "virtual:barz-data-notice";
const RESOLVED_DATA_NOTICE_MODULE = `\0${DATA_NOTICE_MODULE}`;

// The credits page is built from the engine's shipped notice, so it never drifts from the data.
function dataNotice(): Plugin {
  return {
    name: "barz-data-notice",
    resolveId(source) {
      return source === DATA_NOTICE_MODULE ? RESOLVED_DATA_NOTICE_MODULE : null;
    },
    load(id) {
      if (id !== RESOLVED_DATA_NOTICE_MODULE) {
        return null;
      }
      const file = existsSync(DATA_NOTICE) ? DATA_NOTICE : DATA_NOTICE_FALLBACK;
      this.addWatchFile(file);
      return `export default ${JSON.stringify(readFileSync(file, "utf8"))};`;
    },
  };
}

export default defineConfig(({ mode }) => {
  const apiPort = loadEnv(mode, REPO_ROOT, "").PORT ?? DEFAULT_API_PORT;
  const apiProxy = { "/api": { target: `http://localhost:${apiPort}` } };
  return {
    plugins: [react(), tailwindcss(), dataNotice()],
    envDir: REPO_ROOT,
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
      },
      conditions: ["@barz/source", ...defaultClientConditions],
    },
    build: { target: BUILD_TARGET, manifest: true },
    server: { port: 5173, strictPort: true, proxy: apiProxy },
    preview: { port: 4173, strictPort: true, proxy: apiProxy },
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["./test/setup.ts"],
    },
  };
});
