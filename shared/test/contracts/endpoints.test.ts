import type { ResponseConfig, RouteConfig } from "@asteasolutions/zod-to-openapi";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PROBLEM_CONTENT_TYPE, PROBLEM_STATUS, PROBLEM_CODES } from "../../src/contracts/common.js";
import { API_MODULES, apiEndpoints, buildOpenApiDocument } from "../../src/openapi/index.js";

const ERROR_STATUS_MIN = 400;
const SUCCESS_STATUS_MIN = 200;
const SUCCESS_STATUS_MAX = 399;
const STATUS_BY_CODE = new Map<string, number>(Object.entries(PROBLEM_STATUS));

function label(route: RouteConfig): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

function isResponseConfig(response: unknown): response is ResponseConfig {
  return typeof response === "object" && response !== null && !("$ref" in response);
}

function problemCodes(response: ResponseConfig): string[] {
  const media = response.content?.[PROBLEM_CONTENT_TYPE];
  const schema = media !== undefined && "schema" in media ? media.schema : undefined;
  if (!(schema instanceof z.ZodObject)) {
    return [];
  }
  const code: unknown = schema.shape.code;
  return code instanceof z.ZodEnum ? code.options.map(String) : [];
}

function statuses(route: RouteConfig): number[] {
  return Object.keys(route.responses).map(Number);
}

describe("registered endpoints", () => {
  it.each(apiEndpoints.map((route) => [label(route), route] as const))(
    "%s has a success response",
    (_, route) => {
      expect(
        statuses(route).some(
          (status) => status >= SUCCESS_STATUS_MIN && status <= SUCCESS_STATUS_MAX,
        ),
      ).toBe(true);
    },
  );

  it.each(apiEndpoints.map((route) => [label(route), route] as const))(
    "%s lists only catalogue codes that match each status",
    (_, route) => {
      for (const [status, response] of Object.entries(route.responses)) {
        if (Number(status) < ERROR_STATUS_MIN) {
          continue;
        }
        expect(isResponseConfig(response), `${status} is inline`).toBe(true);
        if (!isResponseConfig(response)) {
          continue;
        }
        const codes = problemCodes(response);
        expect(codes.length, `${status} names its codes`).toBeGreaterThan(0);
        for (const code of codes) {
          expect(PROBLEM_CODES, `${status} ${code}`).toContain(code);
          expect(STATUS_BY_CODE.get(code), `${code}'s status`).toBe(Number(status));
        }
      }
    },
  );

  it.each(apiEndpoints.map((route) => [label(route), route] as const))(
    "%s declares exactly the path parameters in its template",
    (_, route) => {
      const inPath = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      const params = route.request?.params;
      const declared = params instanceof z.ZodObject ? Object.keys(params.shape).sort() : [];
      expect(declared).toEqual(inPath);
    },
  );

  it("every route always answers 500 internal_error", () => {
    for (const route of apiEndpoints) {
      const response = route.responses["500"];
      expect(isResponseConfig(response) ? problemCodes(response) : [], label(route)).toEqual([
        "internal_error",
      ]);
    }
  });

  it("operation ids and method-path pairs are unique", () => {
    const ids = apiEndpoints.map((route) => route.operationId);
    expect(new Set(ids).size).toBe(ids.length);
    const pairs = apiEndpoints.map(label);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("every module has endpoints and every endpoint one module tag", () => {
    for (const module of API_MODULES) {
      expect(
        apiEndpoints.some((route) => route.tags?.[0] === module),
        module,
      ).toBe(true);
    }
    for (const route of apiEndpoints) {
      expect(route.tags, label(route)).toHaveLength(1);
    }
  });

  it.each(apiEndpoints.map((route) => [label(route), route] as const))(
    "%s lists 428 exactly when it declares If-Match",
    (_, route) => {
      const headers = route.request?.headers;
      const declaresIfMatch = headers instanceof z.ZodObject && "If-Match" in headers.shape;
      expect("428" in route.responses).toBe(declaresIfMatch);
    },
  );

  it.each(apiEndpoints.map((route) => [label(route), route] as const))(
    "%s documents Retry-After on 503 ai_unavailable",
    (_, route) => {
      const response = route.responses["503"];
      if (!isResponseConfig(response) || !problemCodes(response).includes("ai_unavailable")) {
        return;
      }
      const headers = response.headers;
      expect(headers instanceof z.ZodObject && "Retry-After" in headers.shape).toBe(true);
    },
  );

  it("marks a body required only when it has required fields", () => {
    const required = new Map(
      apiEndpoints.map((route) => [route.operationId, route.request?.body?.required]),
    );
    expect(required.get("rejectSuggestion")).toBe(false);
    expect(required.get("rerunTakeAnalysis")).toBe(false);
    expect(required.get("createSong")).toBe(false);
    expect(required.get("acceptSuggestion")).toBe(true);
    expect(required.get("uploadBeat")).toBe(true);
    expect(required.get("updateMix")).toBe(true);
  });

  it("writes patterns without regex flags", () => {
    const patterns: string[] = [];
    const collect = (node: unknown): void => {
      if (typeof node !== "object" || node === null) {
        return;
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === "pattern" && typeof value === "string") {
          patterns.push(value);
        } else {
          collect(value);
        }
      }
    };
    collect(buildOpenApiDocument(apiEndpoints));
    expect(patterns).toContain("^[\\p{L}\\p{N} -]+$");
    expect(patterns.filter((pattern) => /(?<!\\)\/[a-z]+$/.test(pattern))).toEqual([]);
  });

  it("builds an OpenAPI 3.1 document with every path", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    const paths = new Set(apiEndpoints.map((route) => route.path));
    expect(Object.keys(document.paths ?? {}).sort()).toEqual([...paths].sort());
  });
});
