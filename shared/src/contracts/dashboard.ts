import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId } from "./common.js";
import { endpoint, ok } from "./http.js";
import {
  createdEvent,
  renderEvent,
  statusEvent,
  suggestionEvent,
  takeEvent,
  versionEvent,
} from "./song-history.js";
import { ideasCard } from "./ideas.js";
import { songSummary } from "./songs.js";

export const CONTINUE_SONGS_MAX = 3;
export const ACTIVITY_ITEMS_MAX = 10;

const count = z.number().int().min(0);

export const songCounts = z
  .object({
    idea: count,
    writing: count,
    recording: count,
    mixing: count,
    finished: count,
    archived: count,
    total: count.meta({ description: "Every non-deleted song, archived included." }),
  })
  .meta({
    id: "SongCounts",
    description: "Per status for unarchived songs, plus archived and total.",
  });

export const studioStats = z
  .object({
    in_progress: count,
    finished: count,
    bars_written: count,
    takes_recorded: count,
    ideas_kept: count,
  })
  .meta({ id: "StudioStats" });

const songRef = { song_id: objectId, song_title: z.string() };

export const activityItem = z
  .discriminatedUnion("type", [
    createdEvent.extend(songRef),
    statusEvent.extend(songRef),
    versionEvent.extend(songRef),
    suggestionEvent
      .omit({ original_lines: true, final_lines: true })
      .extend({ ...songRef, status: z.enum(["accepted", "edited"]) }),
    takeEvent.extend(songRef),
    renderEvent.extend(songRef),
  ])
  .meta({ id: "ActivityItem" });
export type ActivityItem = z.infer<typeof activityItem>;

export const dashboardSummary = z
  .object({
    counts: songCounts,
    stats: studioStats,
    continue: z.array(songSummary).max(CONTINUE_SONGS_MAX),
    activity: z.array(activityItem).max(ACTIVITY_ITEMS_MAX),
    ideas: ideasCard
      .nullable()
      .meta({ description: "`null` when the ideas lookup failed; the card hides." }),
  })
  .meta({ id: "DashboardSummary" });
export type DashboardSummary = z.infer<typeof dashboardSummary>;

export const dashboardEndpoints: RouteConfig[] = [
  endpoint({
    module: "dashboard",
    method: "get",
    path: "/dashboard",
    operationId: "getDashboard",
    summary: "Studio home summary",
    description:
      "Counts by status, stats, the three most recently worked-on songs and the ten newest creative events across songs. If any source fails the whole summary fails.",
    access: "verified",
    success: { 200: ok("The summary.", dashboardSummary) },
  }),
];
