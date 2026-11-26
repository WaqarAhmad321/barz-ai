import { z } from "zod";
import { API_BASE_PATH } from "../src/contracts/common.js";
import { API_MODULES, generatedHeader, type ApiModule } from "../src/openapi/modules.js";
import type { OpenApiDocument } from "../src/openapi/index.js";

interface JsonSchema {
  $ref?: string | undefined;
  type?: string | string[] | undefined;
  enum?: unknown[] | undefined;
  const?: unknown;
  format?: string | undefined;
  description?: string | undefined;
  required?: string[] | undefined;
  minimum?: number | undefined;
  maximum?: number | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  pattern?: string | undefined;
  items?: JsonSchema | undefined;
  properties?: Record<string, JsonSchema> | undefined;
  anyOf?: JsonSchema[] | undefined;
  oneOf?: JsonSchema[] | undefined;
  allOf?: JsonSchema[] | undefined;
}

const jsonSchema: z.ZodType<JsonSchema> = z.looseObject({
  $ref: z.string().optional(),
  type: z.union([z.string(), z.array(z.string())]).optional(),
  enum: z.array(z.unknown()).optional(),
  const: z.unknown().optional(),
  format: z.string().optional(),
  description: z.string().optional(),
  required: z.array(z.string()).optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
  pattern: z.string().optional(),
  get items() {
    return jsonSchema.optional();
  },
  get properties() {
    return z.record(z.string(), jsonSchema).optional();
  },
  get anyOf() {
    return z.array(jsonSchema).optional();
  },
  get oneOf() {
    return z.array(jsonSchema).optional();
  },
  get allOf() {
    return z.array(jsonSchema).optional();
  },
});

const media = z.record(z.string(), z.looseObject({ schema: jsonSchema.optional() }));

const operation = z.looseObject({
  operationId: z.string(),
  summary: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.enum(API_MODULES)).length(1),
  parameters: z
    .array(
      z.looseObject({
        name: z.string(),
        in: z.string(),
        required: z.boolean().optional(),
        description: z.string().optional(),
        schema: jsonSchema.optional(),
      }),
    )
    .optional(),
  requestBody: z
    .looseObject({
      required: z.boolean().optional(),
      content: media,
      description: z.string().optional(),
    })
    .optional(),
  responses: z.record(
    z.string(),
    z.looseObject({
      description: z.string(),
      content: media.optional(),
      headers: z
        .record(z.string(), z.looseObject({ description: z.string().optional() }))
        .optional(),
    }),
  ),
});
type Operation = z.infer<typeof operation>;

const METHODS = ["get", "head", "post", "put", "patch", "delete"] as const;

const documentShape = z.looseObject({
  paths: z.record(
    z.string(),
    z.looseObject(Object.fromEntries(METHODS.map((m) => [m, operation.optional()]))),
  ),
  components: z.looseObject({ schemas: z.record(z.string(), jsonSchema).optional() }).optional(),
});

interface Route {
  method: string;
  path: string;
  operation: Operation;
}

const REF_PREFIX = "#/components/schemas/";

function refName(ref: string): string {
  return ref.startsWith(REF_PREFIX) ? ref.slice(REF_PREFIX.length) : ref;
}

function typeOf(schema: JsonSchema | undefined): string {
  if (schema === undefined) {
    return "any";
  }
  if (schema.$ref !== undefined) {
    return `\`${refName(schema.$ref)}\``;
  }
  if (schema.const !== undefined) {
    return `\`${JSON.stringify(schema.const)}\``;
  }
  if (schema.enum !== undefined) {
    return schema.enum.map((value) => `\`${JSON.stringify(value)}\``).join(" \\| ");
  }
  const union = schema.anyOf ?? schema.oneOf;
  if (union !== undefined) {
    return union.map(typeOf).join(" \\| ");
  }
  if (schema.allOf !== undefined) {
    return schema.allOf.map(typeOf).join(" & ");
  }
  const type = Array.isArray(schema.type) ? schema.type.join(" \\| ") : (schema.type ?? "any");
  if (type === "array") {
    return `${typeOf(schema.items)}[]`;
  }
  return schema.format === undefined ? type : `${type} (${schema.format})`;
}

function bounds(schema: JsonSchema): string {
  const parts = [
    schema.minimum === undefined ? null : `min ${schema.minimum}`,
    schema.maximum === undefined ? null : `max ${schema.maximum}`,
    schema.minLength === undefined ? null : `min length ${schema.minLength}`,
    schema.maxLength === undefined ? null : `max length ${schema.maxLength}`,
    schema.pattern === undefined ? null : `pattern \`${schema.pattern}\``,
  ].filter((part) => part !== null);
  return [schema.description, ...parts].filter((part) => part !== undefined).join("; ");
}

function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function collectRefs(
  schema: JsonSchema | undefined,
  into: Set<string>,
  all: Record<string, JsonSchema>,
): void {
  if (schema === undefined) {
    return;
  }
  if (schema.$ref !== undefined) {
    const name = refName(schema.$ref);
    if (!into.has(name)) {
      into.add(name);
      collectRefs(all[name], into, all);
    }
    return;
  }
  for (const child of [
    schema.items,
    ...Object.values(schema.properties ?? {}),
    ...(schema.anyOf ?? []),
    ...(schema.oneOf ?? []),
    ...(schema.allOf ?? []),
  ]) {
    collectRefs(child, into, all);
  }
}

function renderRoute({ method, path, operation: op }: Route): string[] {
  const lines = [
    `## ${method.toUpperCase()} ${API_BASE_PATH}${path}`,
    "",
    `\`${op.operationId}\`: ${op.summary ?? ""}`,
  ];
  if (op.description !== undefined) {
    lines.push("", op.description);
  }
  if (op.parameters !== undefined && op.parameters.length > 0) {
    lines.push("", "| Parameter | In | Required | Type | Notes |", "|---|---|---|---|---|");
    for (const parameter of op.parameters) {
      lines.push(
        `| \`${parameter.name}\` | ${parameter.in} | ${parameter.required === true ? "yes" : "no"} | ${typeOf(parameter.schema)} | ${cell(parameter.description ?? "")} |`,
      );
    }
  }
  if (op.requestBody !== undefined) {
    const bodies = Object.entries(op.requestBody.content).map(
      ([type, body]) => `${typeOf(body.schema)} as \`${type}\``,
    );
    lines.push(
      "",
      `Request body${op.requestBody.required === true ? " (required)" : ""}: ${bodies.join(", ")}`,
    );
  }
  lines.push("", "| Status | Body | Description |", "|---|---|---|");
  for (const [status, response] of Object.entries(op.responses)) {
    const bodies = Object.entries(response.content ?? {}).map(
      ([type, body]) => `${typeOf(body.schema)} (\`${type}\`)`,
    );
    const headers = Object.keys(response.headers ?? {}).map((name) => `\`${name}\` header`);
    lines.push(
      `| ${status} | ${[...bodies, ...headers].join(", ") || "none"} | ${cell(response.description)} |`,
    );
  }
  lines.push("");
  return lines;
}

function renderSchema(name: string, schema: JsonSchema): string[] {
  const lines = [`### ${name}`, ""];
  if (schema.description !== undefined) {
    lines.push(schema.description, "");
  }
  if (schema.properties === undefined) {
    lines.push(typeOf({ ...schema, description: undefined }), "");
    return lines;
  }
  const required = new Set(schema.required ?? []);
  lines.push("| Field | Type | Required | Notes |", "|---|---|---|---|");
  for (const [field, property] of Object.entries(schema.properties)) {
    lines.push(
      `| \`${field}\` | ${typeOf(property)} | ${required.has(field) ? "yes" : "no"} | ${cell(bounds(property))} |`,
    );
  }
  lines.push("");
  return lines;
}

export function contractsPath(module: ApiModule): URL {
  return new URL(`../../.claude/skills/${module}/CONTRACTS.md`, import.meta.url);
}

export function renderContractsMarkdown(document: OpenApiDocument): Map<ApiModule, string> {
  const parsed = documentShape.parse(JSON.parse(JSON.stringify(document)));
  const schemas = parsed.components?.schemas ?? {};
  const routes = new Map<ApiModule, Route[]>(API_MODULES.map((module) => [module, []]));
  for (const [path, item] of Object.entries(parsed.paths)) {
    for (const method of METHODS) {
      const op = operation.optional().parse(item[method]);
      const module = op?.tags[0];
      if (op !== undefined && module !== undefined) {
        routes.get(module)?.push({ method, path, operation: op });
      }
    }
  }
  const files = new Map<ApiModule, string>();
  for (const [module, moduleRoutes] of routes) {
    const refs = new Set<string>();
    for (const { operation: op } of moduleRoutes) {
      for (const response of Object.values(op.responses)) {
        for (const body of Object.values(response.content ?? {})) {
          collectRefs(body.schema, refs, schemas);
        }
      }
      for (const body of Object.values(op.requestBody?.content ?? {})) {
        collectRefs(body.schema, refs, schemas);
      }
      for (const parameter of op.parameters ?? []) {
        collectRefs(parameter.schema, refs, schemas);
      }
    }
    const lines = [
      generatedHeader("pnpm gen:docs", "the OpenAPI document built from shared/src/contracts"),
      "",
      `# ${module} API contracts`,
      "",
      `Operations tagged \`${module}\` in \`docs/api/openapi.yaml\`. Errors are \`application/problem+json\` with a \`code\` from core's catalogue.`,
      "",
    ];
    if (moduleRoutes.length === 0) {
      lines.push("No endpoints yet.", "");
    }
    for (const route of moduleRoutes) {
      lines.push(...renderRoute(route));
    }
    if (refs.size > 0) {
      lines.push("## Schemas", "");
      for (const name of [...refs].sort()) {
        const schema = schemas[name];
        if (schema !== undefined) {
          lines.push(...renderSchema(name, schema));
        }
      }
    }
    files.set(module, `${lines.join("\n").trimEnd()}\n`);
  }
  return files;
}
