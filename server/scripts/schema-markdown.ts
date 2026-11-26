import { glob } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Schema } from "mongoose";
import { z } from "zod";
import { API_MODULES, generatedHeader, type ApiModule } from "@barz/shared/openapi";

const SERVER_SRC = fileURLToPath(new URL("../src/", import.meta.url));
const MODEL_FILES = "**/*.model.ts";

interface DeclaredField {
  path: string;
  instance: string;
  required: boolean;
  notes: string;
}

export interface DeclaredSchema {
  module: ApiModule;
  file: string;
  name: string;
  collection: string | undefined;
  fields: DeclaredField[];
  indexes: [Record<string, unknown>, Record<string, unknown>][];
}

const pathOptions = z.looseObject({
  enum: z.array(z.union([z.string(), z.number()])).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  minlength: z.number().optional(),
  maxlength: z.number().optional(),
  select: z.boolean().optional(),
  default: z.unknown().optional(),
});

function moduleOf(file: string): ApiModule {
  const [top, name] = file.split(path.sep);
  const module = top === "core" ? "core" : top === "modules" ? name : undefined;
  const known = API_MODULES.find((candidate) => candidate === module);
  if (known === undefined) {
    throw new Error(`${file} is not under src/core or a known src/modules/<module> folder.`);
  }
  return known;
}

function fieldNotes(options: unknown): string {
  const parsed = pathOptions.safeParse(options);
  if (!parsed.success) {
    return "";
  }
  const { enum: values, min, max, minlength, maxlength, select } = parsed.data;
  return [
    values === undefined
      ? null
      : `one of ${values.map((value) => `\`${String(value)}\``).join(", ")}`,
    min === undefined ? null : `min ${min}`,
    max === undefined ? null : `max ${max}`,
    minlength === undefined ? null : `min length ${minlength}`,
    maxlength === undefined ? null : `max length ${maxlength}`,
    select === false ? "not selected by default" : null,
  ]
    .filter((note) => note !== null)
    .join("; ");
}

export async function findDeclaredSchemas(): Promise<DeclaredSchema[]> {
  const declared: DeclaredSchema[] = [];
  for await (const file of glob(MODEL_FILES, { cwd: SERVER_SRC })) {
    const namespace: unknown = await import(pathToFileURL(path.join(SERVER_SRC, file)).href);
    if (typeof namespace !== "object" || namespace === null) {
      continue;
    }
    for (const [name, value] of Object.entries(namespace)) {
      if (!(value instanceof Schema)) {
        continue;
      }
      const fields: DeclaredField[] = [];
      value.eachPath((field, type) => {
        fields.push({
          path: field,
          instance: type.instance,
          required: type.isRequired === true,
          notes: fieldNotes(type.options),
        });
      });
      const collection = value.get("collection");
      declared.push({
        module: moduleOf(file),
        file,
        name,
        collection: typeof collection === "string" ? collection : undefined,
        fields,
        indexes: value.indexes(),
      });
    }
  }
  return declared.sort((a, b) => `${a.file}:${a.name}`.localeCompare(`${b.file}:${b.name}`));
}

function renderSchema({ file, name, collection, fields, indexes }: DeclaredSchema): string[] {
  const lines = [
    `## ${collection ?? name}`,
    "",
    `\`${name}\` in \`server/src/${file.split(path.sep).join("/")}\`.`,
    "",
    "| Field | Type | Required | Notes |",
    "|---|---|---|---|",
  ];
  for (const field of fields) {
    lines.push(
      `| \`${field.path}\` | ${field.instance} | ${field.required ? "yes" : "no"} | ${field.notes} |`,
    );
  }
  lines.push("", indexes.length === 0 ? "Indexes: `_id` only." : "Indexes:", "");
  for (const [fields, options] of indexes) {
    const flags = Object.entries(options)
      .filter(([, value]) => value !== undefined && value !== false)
      .map(([option, value]) => `${option}: ${JSON.stringify(value)}`);
    lines.push(
      `- \`${JSON.stringify(fields)}\`${flags.length === 0 ? "" : ` (${flags.join(", ")})`}`,
    );
  }
  lines.push("");
  return lines;
}

export function schemaPath(module: ApiModule): URL {
  return new URL(`../../.claude/skills/${module}/SCHEMA.md`, import.meta.url);
}

export function renderSchemaMarkdown(declared: readonly DeclaredSchema[]): Map<ApiModule, string> {
  const files = new Map<ApiModule, string>();
  for (const module of API_MODULES) {
    const schemas = declared.filter((schema) => schema.module === module);
    const lines = [
      generatedHeader("pnpm gen:docs", "the Mongoose schemas in server/src/**/*.model.ts"),
      "",
      `# ${module} collections`,
      "",
      "Indexes are built only by migrations in `server/migrations/`; J-CORE-14 fails when one is missing.",
      "",
    ];
    if (schemas.length === 0) {
      lines.push("No collections yet.", "");
    }
    for (const schema of schemas) {
      lines.push(...renderSchema(schema));
    }
    files.set(module, `${lines.join("\n").trimEnd()}\n`);
  }
  return files;
}
