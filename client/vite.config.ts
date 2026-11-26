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
const MISSING_NOTICE =
  "shared/data/NOTICE.md is missing, and /credits is built from it. It ships with the lyric engine's data in shared/data/; add it before building for production.";
const DEV_NOTICE_FALLBACK = [
  "# Data notices",
  "",
  "`shared/data/NOTICE.md` is not in this checkout, so the data credits can't be shown. A production build stops without it.",
  "",
].join("\n");

const DATA_NOTICE_MODULE = "virtual:barz-data-notice";
const RESOLVED_DATA_NOTICE_MODULE = `\0${DATA_NOTICE_MODULE}`;

// The credits page is built from the engine's shipped notice, so it never drifts from the data;
// a production build refuses to ship without it.
function dataNotice(): Plugin {
  let command: "build" | "serve" = "serve";
  return {
    name: "barz-data-notice",
    configResolved(config) {
      command = config.command;
    },
    resolveId(source) {
      return source === DATA_NOTICE_MODULE ? RESOLVED_DATA_NOTICE_MODULE : null;
    },
    load(id) {
      if (id !== RESOLVED_DATA_NOTICE_MODULE) {
        return null;
      }
      this.addWatchFile(DATA_NOTICE);
      if (existsSync(DATA_NOTICE)) {
        return `export default ${JSON.stringify(readFileSync(DATA_NOTICE, "utf8"))};`;
      }
      if (command === "build") {
        this.error(MISSING_NOTICE);
      }
      this.warn(MISSING_NOTICE);
      return `export default ${JSON.stringify(DEV_NOTICE_FALLBACK)};`;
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
