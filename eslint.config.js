import path from "node:path";
import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import { reactRefresh } from "eslint-plugin-react-refresh";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const CLIENT_SRC = path.join(import.meta.dirname, "client", "src");
// One lane owns the studio shell and songs, so the shell may use the songs feature directly.
const ALLOWED_FEATURE_IMPORTS = new Map([["studio", new Set(["songs"])]]);

function clientLayerOf(file) {
  const relative = path.relative(CLIENT_SRC, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  const [top, feature] = relative.split(path.sep);
  if (top === "features" && feature !== undefined) {
    return { layer: "features", feature };
  }
  return top === "shared" || top === "app" ? { layer: top } : null;
}

function resolveClientImport(source, file) {
  if (source.startsWith("@/")) {
    return path.join(CLIENT_SRC, source.slice(2));
  }
  return source.startsWith(".") ? path.resolve(path.dirname(file), source) : null;
}

function boundaryViolation(from, to) {
  if (from.layer === "shared" && to.layer !== "shared") {
    return "sharedImportsUp";
  }
  if (from.layer === "features" && to.layer === "app") {
    return "featureImportsApp";
  }
  if (
    from.layer === "features" &&
    to.layer === "features" &&
    to.feature !== from.feature &&
    !ALLOWED_FEATURE_IMPORTS.get(from.feature)?.has(to.feature)
  ) {
    return "featureImportsFeature";
  }
  return null;
}

const featureBoundaries = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      sharedImportsUp:
        "client/src/shared may not import from app or features; dependencies point shared -> features -> app.",
      featureImportsApp:
        "A feature may not import from client/src/app; dependencies point shared -> features -> app.",
      featureImportsFeature:
        "Features don't import each other (only features/studio may import features/songs). Move shared code to client/src/shared, or refresh another feature through a query-key root.",
    },
  },
  create(context) {
    const from = clientLayerOf(context.filename);
    if (from === null) {
      return {};
    }
    function check(node) {
      const source = node.source;
      if (source?.type !== "Literal" || typeof source.value !== "string") {
        return;
      }
      const target = resolveClientImport(source.value, context.filename);
      const to = target === null ? null : clientLayerOf(target);
      const messageId = to === null ? null : boundaryViolation(from, to);
      if (messageId !== null) {
        context.report({ node: source, messageId });
      }
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

const ENGINE_SRC = path.join(import.meta.dirname, "shared", "src", "engine");

function isInsideEngine(file) {
  const relative = path.relative(ENGINE_SRC, file);
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

// FR-LYR-22: the engine runs unchanged in Node, a Web Worker and the browser, so it imports only
// its own files (no Node built-ins, no packages, no API contracts).
const engineSelfContained = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      outsideEngine:
        "shared/src/engine imports only its own files: no Node built-ins, packages or contracts (lyric-engine FR-LYR-22).",
    },
  },
  create(context) {
    if (!isInsideEngine(context.filename)) {
      return {};
    }
    function check(node) {
      const source = node.source;
      if (source?.type !== "Literal" || typeof source.value !== "string") {
        return;
      }
      const relative = source.value.startsWith(".");
      if (
        !relative ||
        !isInsideEngine(path.resolve(path.dirname(context.filename), source.value))
      ) {
        context.report({ node: source, messageId: "outsideEngine" });
      }
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

const ENGINE_FORBIDDEN_GLOBALS = [
  "window",
  "document",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "fetch",
  "XMLHttpRequest",
  "Buffer",
  "process",
  "require",
  "global",
  "__dirname",
  "__filename",
].map((name) => ({
  name,
  message:
    "The engine is pure and runs in any runtime; pass data in instead (lyric-engine FR-LYR-22).",
}));

const barz = {
  rules: { "feature-boundaries": featureBoundaries, "engine-self-contained": engineSelfContained },
};

export default defineConfig(
  globalIgnores([
    "**/dist/",
    "**/coverage/",
    "**/playwright-report/",
    "**/test-results/",
    "audio/",
    "docs/",
    ".claude/",
  ]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      eqeqeq: ["error", "always"],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["server/src/**/*.ts"],
    ignores: ["server/src/config.ts"],
    languageOptions: { globals: globals.node },
    rules: {
      "no-console": "error",
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read configuration from src/config.ts, the only module that reads process.env.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "mongoose",
              importNames: ["connect", "connection", "model"],
              message:
                "Each app has its own connection: register models with deps.db.model() in a repository.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.name='mongoose'][property.name=/^(connect|connection|model)$/]",
          message:
            "Each app has its own connection: open it with openDatabase() and register models with deps.db.model().",
        },
      ],
    },
  },
  {
    // Mongoose types schema path options as a class, and object literals are how schemas are written.
    files: ["server/src/**/*.model.ts"],
    rules: { "@typescript-eslint/no-unsafe-class-instance-assignment": "off" },
  },
  {
    files: ["server/migrations/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.",
              message:
                "Migrations run under Node's type stripping, which can't resolve relative TypeScript imports; import packages only.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["shared/src/engine/**/*.ts"],
    plugins: { barz },
    rules: {
      "barz/engine-self-contained": "error",
      "no-restricted-globals": ["error", ...ENGINE_FORBIDDEN_GLOBALS],
    },
  },
  {
    files: ["client/src/**/*.{ts,tsx}", "client/test/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite()],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["client/src/**/*.{ts,tsx}"],
    plugins: { barz },
    rules: { "barz/feature-boundaries": "error" },
  },
  {
    files: ["client/**/*.tsx", "landing/**/*.tsx"],
    extends: [jsxA11y.flatConfigs.recommended],
    rules: {
      "jsx-a11y/label-has-associated-control": [
        "error",
        {
          controlComponents: [
            "Checkbox",
            "RadioGroupItem",
            "Switch",
            "Slider",
            "Input",
            "Textarea",
          ],
          depth: 4,
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message:
            "Render text as React children; raw HTML would bypass escaping and the CSP's protection.",
        },
      ],
    },
  },
  {
    files: ["client/src/shared/ui/**/*.tsx"],
    rules: { "react-refresh/only-export-components": "off" },
  },
  {
    files: ["**/*.js"],
    extends: [js.configs.recommended, tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["deploy/mongo-init.js"],
    languageOptions: { globals: { db: "readonly" } },
  },
  prettier,
);
