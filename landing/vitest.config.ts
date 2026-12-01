import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@barz/shared/engine": path.resolve(import.meta.dirname, "../shared/src/engine/index.ts"),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    env: { NEXT_PUBLIC_APP_URL: "https://studio.example.com" },
  },
});
