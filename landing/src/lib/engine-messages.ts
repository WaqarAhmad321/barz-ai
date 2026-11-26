import type { AnalyzedBar } from "./marks";

export type EngineRequest =
  | { type: "load"; url: string }
  | { type: "analyze"; id: number; bars: readonly string[]; bpm: number | null };

export type EngineResponse =
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "result"; id: number; bars: AnalyzedBar[] };

const RESPONSE_TYPES: ReadonlySet<unknown> = new Set(["ready", "failed", "result"]);

export function isEngineResponse(value: unknown): value is EngineResponse {
  return (
    typeof value === "object" && value !== null && "type" in value && RESPONSE_TYPES.has(value.type)
  );
}

export function isEngineRequest(value: unknown): value is EngineRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value.type === "load" || value.type === "analyze")
  );
}
