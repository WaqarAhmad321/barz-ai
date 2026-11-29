import {
  HISTORY_TYPES,
  type HistoryEvent,
  type HistoryPage,
  type HistoryQuery,
} from "@barz/shared";
import { ValidationError } from "../../core/http/errors.js";
import { historySourcesOf, type HistoryCursor } from "./links.js";
import type { SongsContext } from "./song-state.js";
import { toVersionEvent } from "./songs.dto.js";
import { songNotFound } from "./versions.service.js";

const CURSOR_SEPARATOR = ":";
const OBJECT_ID = /^[0-9a-f]{24}$/u;

function encodeHistoryCursor(event: HistoryEvent): string {
  const at = new Date(event.at).getTime();
  return Buffer.from(`${String(at)}${CURSOR_SEPARATOR}${event.id}`, "utf8").toString("base64url");
}

function decodeHistoryCursor(cursor: string): HistoryCursor {
  const [millis, id, ...rest] = Buffer.from(cursor, "base64url")
    .toString("utf8")
    .split(CURSOR_SEPARATOR);
  const time = Number(millis);
  if (rest.length > 0 || id === undefined || !OBJECT_ID.test(id) || !Number.isSafeInteger(time)) {
    throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  }
  return { at: new Date(time), id };
}

// Newest first by (at, id); ids are unique across collections, so this is a total order.
export function compareEvents(a: HistoryEvent, b: HistoryEvent): number {
  const byTime = new Date(b.at).getTime() - new Date(a.at).getTime();
  if (byTime !== 0) {
    return byTime;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function isOlder(event: { at: Date; id: string }, before: HistoryCursor | null): boolean {
  if (before === null) {
    return true;
  }
  const diff = event.at.getTime() - before.at.getTime();
  return diff < 0 || (diff === 0 && event.id < before.id);
}

export function createHistoryService(ctx: SongsContext) {
  const { core, songs, versions } = ctx;

  return {
    async history(userId: string, songId: string, query: HistoryQuery): Promise<HistoryPage> {
      const song = await songs.findLive(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      const types = new Set(query.types ?? HISTORY_TYPES);
      const before = query.cursor === undefined ? null : decodeHistoryCursor(query.cursor);
      const want = query.limit + 1;
      const events: HistoryEvent[] = [];
      if (types.has("created") && isOlder({ at: song.created_at, id: song.id }, before)) {
        events.push({ type: "created", id: song.id, at: song.created_at.toISOString() });
      }
      if (types.has("status")) {
        for (const change of song.status_history) {
          if (isOlder(change, before)) {
            events.push({
              type: "status",
              id: change.id,
              at: change.at.toISOString(),
              from: change.from,
              to: change.to,
              source: change.source,
            });
          }
        }
      }
      if (types.has("version")) {
        const page = await versions.historyPage(userId, songId, before, want);
        events.push(...page.map(toVersionEvent));
      }
      // A failing source fails the request: a timeline with one module's events missing would
      // look like lost work.
      for (const [type, source] of historySourcesOf(core)) {
        if (types.has(type)) {
          events.push(...(await source(userId, songId, { before, limit: want })));
        }
      }
      const ordered = events.sort(compareEvents);
      const items = ordered.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items,
        next_cursor:
          ordered.length > query.limit && last !== undefined ? encodeHistoryCursor(last) : null,
      };
    },
  };
}
