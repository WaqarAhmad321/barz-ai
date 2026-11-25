import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type RouteConfig,
} from "@asteasolutions/zod-to-openapi";
import { API_BASE_PATH } from "../contracts/common.js";

export type OpenApiDocument = ReturnType<OpenApiGeneratorV31["generateDocument"]>;

export function buildOpenApiDocument(endpoints: readonly RouteConfig[]): OpenApiDocument {
  const registry = new OpenAPIRegistry();
  for (const endpoint of endpoints) {
    registry.registerPath(endpoint);
  }
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "BARZ AI API",
      version: "1.0.0",
      description: "The BARZ AI studio API. Errors are RFC 9457 application/problem+json.",
    },
    servers: [{ url: API_BASE_PATH }],
  });
}
