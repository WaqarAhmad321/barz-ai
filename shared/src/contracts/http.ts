import type { ResponseConfig, RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import type { ApiModule } from "../openapi/modules.js";
import {
  PROBLEM_CONTENT_TYPE,
  problemDetails,
  type ProblemCode,
  type ProblemCodeWithStatus,
} from "./common.js";

export const JSON_CONTENT_TYPE = "application/json";
export const MERGE_PATCH_CONTENT_TYPE = "application/merge-patch+json";
export const MULTIPART_CONTENT_TYPE = "multipart/form-data";
export const EVENT_STREAM_CONTENT_TYPE = "text/event-stream";
export const BINARY_CONTENT_TYPE = "application/octet-stream";

export const ERROR_STATUSES = [
  400, 401, 403, 404, 405, 409, 413, 415, 416, 422, 428, 429, 500, 502, 503,
] as const;
export type ErrorStatus = (typeof ERROR_STATUSES)[number];

export type ErrorCodes = { [Status in ErrorStatus]?: readonly ProblemCodeWithStatus<Status>[] };
export type ProblemExtensions = Partial<Record<ErrorStatus, z.ZodRawShape>>;
export type ErrorNotes = Partial<Record<ErrorStatus, string>>;

// "integration": called by another service with X-Integration-Token, never by a browser.
export type Access = "anyone" | "user" | "verified" | "integration";
export type HttpMethod = "get" | "head" | "post" | "put" | "patch" | "delete";
export type BodyKind = "json" | "merge_patch" | "multipart";

export interface EndpointBody {
  kind: BodyKind;
  schema: z.ZodType;
  description?: string;
}

export interface EndpointSpec {
  module: ApiModule;
  method: HttpMethod;
  path: string;
  operationId: string;
  summary: string;
  description?: string;
  access: Access;
  params?: z.ZodObject;
  query?: z.ZodObject;
  headers?: z.ZodObject;
  body?: EndpointBody;
  success: Record<number, ResponseConfig>;
  errors?: ErrorCodes;
  problem_extensions?: ProblemExtensions;
  error_notes?: ErrorNotes;
  allowed_methods?: readonly string[];
}

const STATE_CHANGING_METHODS: ReadonlySet<HttpMethod> = new Set(["post", "put", "patch", "delete"]);

const ACCESS_ERRORS: Record<Access, ErrorCodes> = {
  anyone: {},
  user: { 401: ["unauthenticated"] },
  verified: { 401: ["unauthenticated"], 403: ["email_not_verified"] },
  integration: { 401: ["invalid_integration_token"], 503: ["integration_unavailable"] },
};

const BODY_ERRORS: Record<BodyKind, ErrorCodes> = {
  json: {
    400: ["validation_failed", "invalid_json"],
    413: ["payload_too_large"],
    415: ["unsupported_media_type"],
  },
  merge_patch: {
    400: ["validation_failed", "invalid_json"],
    413: ["payload_too_large"],
    415: ["unsupported_media_type"],
  },
  multipart: {
    400: ["validation_failed", "upload_missing"],
    413: ["file_too_large", "quota_exceeded"],
    415: ["unsupported_media_type"],
  },
};

const ALWAYS_ERRORS: ErrorCodes = { 429: ["rate_limited"], 500: ["internal_error"] };

function mergeErrors(sources: readonly ErrorCodes[]): Map<ErrorStatus, ProblemCode[]> {
  const merged = new Map<ErrorStatus, ProblemCode[]>();
  for (const status of ERROR_STATUSES) {
    const codes = new Set<ProblemCode>();
    for (const source of sources) {
      for (const code of source[status] ?? []) {
        codes.add(code);
      }
    }
    if (codes.size > 0) {
      merged.set(status, [...codes]);
    }
  }
  return merged;
}

function codeList(codes: readonly ProblemCode[]): string {
  return codes.map((code) => `\`${code}\``).join(", ");
}

function errorResponse(
  status: ErrorStatus,
  codes: readonly [ProblemCode, ...ProblemCode[]],
  spec: EndpointSpec,
): ResponseConfig {
  const schema = problemDetails.extend({
    ...spec.problem_extensions?.[status],
    code: z.enum(codes),
  });
  const note = spec.error_notes?.[status];
  const allowed_methods = spec.allowed_methods;
  const response: ResponseConfig = {
    description: `${status} ${codeList(codes)}.${note === undefined ? "" : ` ${note}`}`,
    content: { [PROBLEM_CONTENT_TYPE]: { schema } },
  };
  if (status === 405 && allowed_methods !== undefined) {
    response.headers = z.object({
      Allow: z.string().meta({
        description: "The methods this path accepts.",
        example: allowed_methods.join(", "),
      }),
    });
  }
  if (status === 429) {
    response.headers = z.object({
      "Retry-After": z.string().meta({ description: "Seconds until a retry can succeed." }),
    });
  }
  if (status === 503 && codes.includes("ai_unavailable")) {
    response.headers = z.object({
      "Retry-After": z.string().optional().meta({
        description: "Seconds until the AI may answer again; sent with `ai_unavailable`.",
      }),
    });
  }
  return response;
}

function bodyContent(body: EndpointBody) {
  const media = { schema: body.schema };
  switch (body.kind) {
    case "json":
      return { [JSON_CONTENT_TYPE]: media };
    case "merge_patch":
      return { [MERGE_PATCH_CONTENT_TYPE]: media, [JSON_CONTENT_TYPE]: media };
    case "multipart":
      return { [MULTIPART_CONTENT_TYPE]: media };
  }
}

function inferredErrors(spec: EndpointSpec): ErrorCodes {
  const inferred: ErrorCodes = {};
  if (STATE_CHANGING_METHODS.has(spec.method) && spec.access !== "integration") {
    inferred[403] = ["origin_rejected"];
  }
  if (spec.params !== undefined) {
    inferred[404] = ["not_found"];
  }
  if (spec.query !== undefined || spec.headers !== undefined) {
    inferred[400] = ["validation_failed"];
  }
  if (spec.allowed_methods !== undefined) {
    inferred[405] = ["method_not_allowed"];
  }
  return inferred;
}

function bodyRequired(body: EndpointBody): boolean {
  return body.kind === "merge_patch" || !body.schema.safeParse({}).success;
}

function isNonEmpty<Item>(items: readonly Item[]): items is readonly [Item, ...Item[]] {
  return items.length > 0;
}

export function endpoint(spec: EndpointSpec): RouteConfig {
  const errors = mergeErrors([
    ACCESS_ERRORS[spec.access],
    spec.body === undefined ? {} : BODY_ERRORS[spec.body.kind],
    inferredErrors(spec),
    spec.errors ?? {},
    ALWAYS_ERRORS,
  ]);
  const responses: Record<string, ResponseConfig> = {};
  for (const [status, response] of Object.entries(spec.success)) {
    responses[status] = response;
  }
  for (const [status, codes] of errors) {
    if (isNonEmpty(codes)) {
      responses[String(status)] = errorResponse(status, codes, spec);
    }
  }
  const request: NonNullable<RouteConfig["request"]> = {};
  if (spec.params !== undefined) {
    request.params = spec.params;
  }
  if (spec.query !== undefined) {
    request.query = spec.query;
  }
  if (spec.headers !== undefined) {
    request.headers = spec.headers;
  }
  if (spec.body !== undefined) {
    request.body = {
      required: bodyRequired(spec.body),
      content: bodyContent(spec.body),
      ...(spec.body.description === undefined ? {} : { description: spec.body.description }),
    };
  }
  return {
    method: spec.method,
    path: spec.path,
    operationId: spec.operationId,
    tags: [spec.module],
    summary: spec.summary,
    ...(spec.description === undefined ? {} : { description: spec.description }),
    ...(Object.keys(request).length === 0 ? {} : { request }),
    responses,
  };
}

const location = z.object({
  Location: z.string().meta({ description: "The new resource's path under /api/v1." }),
});

export function ok(description: string, schema: z.ZodType): ResponseConfig {
  return { description, content: { [JSON_CONTENT_TYPE]: { schema } } };
}

export function created(description: string, schema: z.ZodType): ResponseConfig {
  return { description, headers: location, content: { [JSON_CONTENT_TYPE]: { schema } } };
}

export function accepted(description: string, schema: z.ZodType): ResponseConfig {
  return { description, content: { [JSON_CONTENT_TYPE]: { schema } } };
}

export function acceptedAt(description: string, schema: z.ZodType): ResponseConfig {
  return { description, headers: location, content: { [JSON_CONTENT_TYPE]: { schema } } };
}

export function noContent(description: string): ResponseConfig {
  return { description };
}

export function eventStream(description: string, schema: z.ZodType): ResponseConfig {
  return { description, content: { [EVENT_STREAM_CONTENT_TYPE]: { schema } } };
}
