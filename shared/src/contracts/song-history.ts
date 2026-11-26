import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, timestamp } from "./common.js";
import { suggestionKind } from "./ai.js";
import { endpoint, ok } from "./http.js";
import { MASTER_TARGETS } from "./mix.js";
import { takeRole, takeStatus } from "./recordings.js";
import { songParams, songStatus, statusSource, versionReason } from "./songs.js";
import { commaList } from "./text.js";

export const HISTORY_TYPES = [
  "created",
  "status",
  "version",
  "suggestion",
  "take",
  "render",
] as const;
export const historyType = z.enum(HISTORY_TYPES).meta({ id: "HistoryType" });
export type HistoryType = z.infer<typeof historyType>;

export const DECIDED_SUGGESTION_STATUSES = ["accepted", "edited", "rejected"] as const;
export const HISTORY_RENDER_KINDS = ["mix", "master"] as const;

const eventBase = { id: objectId, at: timestamp };

export const createdEvent = z.object({ ...eventBase, type: z.literal("created") });

export const statusEvent = z.object({
  ...eventBase,
  type: z.literal("status"),
  from: songStatus.nullable(),
  to: songStatus,
  source: statusSource,
});

export const versionEvent = z.object({
  ...eventBase,
  type: z.literal("version"),
  version_id: objectId,
  number: z.number().int().min(1),
  name: z.string().nullable(),
  reason: versionReason,
});

export const suggestionEvent = z.object({
  ...eventBase,
  type: z.literal("suggestion"),
  suggestion_id: objectId,
  kind: suggestionKind,
  status: z.enum(DECIDED_SUGGESTION_STATUSES),
  original_lines: z.array(z.string()),
  final_lines: z.array(z.string()).nullable(),
});

export const takeEvent = z.object({
  ...eventBase,
  type: z.literal("take"),
  take_id: objectId,
  name: z.string(),
  role: takeRole,
  duration_ms: z.number().int().min(0).nullable(),
  status: takeStatus,
});

export const renderEvent = z.object({
  ...eventBase,
  type: z.literal("render"),
  render_id: objectId,
  kind: z.enum(HISTORY_RENDER_KINDS),
  target: z.enum(MASTER_TARGETS).nullable(),
  achieved_lufs: z.number().nullable(),
});

export const historyEvent = z
  .discriminatedUnion("type", [
    createdEvent,
    statusEvent,
    versionEvent,
    suggestionEvent,
    takeEvent,
    renderEvent,
  ])
  .meta({
    id: "HistoryEvent",
    description: "One creative event, ordered by `(at, id)` descending.",
  });
export type HistoryEvent = z.infer<typeof historyEvent>;

export const historyPage = pageOf(historyEvent).meta({ id: "HistoryPage" });
export type HistoryPage = z.infer<typeof historyPage>;

export const historyQuery = paginationQuery.extend({
  types: commaList(historyType, HISTORY_TYPES.length)
    .optional()
    .meta({ description: "Comma-separated event types, any of." }),
});
export type HistoryQuery = z.infer<typeof historyQuery>;

export const songHistoryEndpoints: RouteConfig[] = [
  endpoint({
    module: "songs",
    method: "get",
    path: "/songs/{song_id}/history",
    operationId: "getSongHistory",
    summary: "The song's creative history, newest first",
    description:
      "Song created, status changes, versions, decided suggestions, takes and ready mixes and masters. Following cursors returns every event once; if any source fails the request fails.",
    access: "verified",
    params: songParams,
    query: historyQuery,
    success: { 200: ok("A page of events.", historyPage) },
  }),
];
