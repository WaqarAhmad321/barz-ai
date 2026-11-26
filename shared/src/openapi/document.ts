import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type RouteConfig,
} from "@asteasolutions/zod-to-openapi";
import { API_BASE_PATH } from "../contracts/common.js";

export type OpenApiDocument = ReturnType<OpenApiGeneratorV31["generateDocument"]>;

const REGEX_FLAGS_SUFFIX = /(?<!\\)\/[dgimsuvy]+$/;

function stripRegexFlags(node: unknown): void {
  if (typeof node !== "object" || node === null) {
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "pattern" && typeof value === "string") {
      Reflect.set(node, key, value.replace(REGEX_FLAGS_SUFFIX, ""));
    } else {
      stripRegexFlags(value);
    }
  }
}

export function buildOpenApiDocument(endpoints: readonly RouteConfig[]): OpenApiDocument {
  const registry = new OpenAPIRegistry();
  for (const endpoint of endpoints) {
    registry.registerPath(endpoint);
  }
  const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "BARZ AI API",
      version: "1.0.0",
      description: "The BARZ AI studio API. Errors are RFC 9457 application/problem+json.",
    },
    servers: [{ url: API_BASE_PATH }],
  });
  stripRegexFlags(document);
  return document;
}
