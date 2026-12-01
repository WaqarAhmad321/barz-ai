import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import root from "../eslint.config.js";

export default defineConfig(
  globalIgnores([".next/", "next-env.d.ts", "public/", ".shots/"]),
  root,
  {
    files: ["src/**/*.{ts,tsx}", "test/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
    plugins: { "@next/next": nextPlugin },
    languageOptions: { globals: globals.browser },
    settings: { next: { rootDir: import.meta.dirname } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
    },
  },
  {
    // Rendered to PNG by next/og, never shown as a page; the rule only skips these by cwd-relative path.
    files: ["src/app/og/**/*.tsx", "src/app/{opengraph-image,twitter-image,apple-icon,icon}.tsx"],
    rules: { "@next/next/no-img-element": "off" },
  },
);
