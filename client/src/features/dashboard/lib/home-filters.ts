import { SONG_SORTS, SONG_STATUSES, type SongStatus } from "@barz/shared";
import type { LibraryParams, LibrarySort } from "../api/dashboard-api";

const Q_MAX = 100;

function isStatus(value: string): value is SongStatus {
  return SONG_STATUSES.some((status) => status === value);
}

function isSort(value: string): value is LibrarySort {
  return SONG_SORTS.some((sort) => sort === value);
}

// FR-DASH-08: filters live in the URL; anything invalid falls back to the default.
export function parseHomeFilters(params: URLSearchParams): {
  filters: LibraryParams;
  valid: boolean;
} {
  const q = (params.get("q") ?? "").slice(0, Q_MAX);
  const rawStatus = params.get("status");
  const parts = rawStatus === null || rawStatus === "" ? [] : rawStatus.split(",");
  const status = [...new Set(parts.filter(isStatus))];
  const rawSort = params.get("sort");
  const sort: LibrarySort = rawSort !== null && isSort(rawSort) ? rawSort : "recent";
  const rawArchived = params.get("archived");
  const archived = rawArchived === "1";
  const valid =
    status.length === parts.length &&
    (rawSort === null || isSort(rawSort)) &&
    (rawArchived === null || rawArchived === "1");
  return { filters: { q, status, sort, archived }, valid };
}

export function homeSearch(filters: LibraryParams): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.q !== "") {
    next.set("q", filters.q);
  }
  if (filters.status.length > 0) {
    next.set("status", filters.status.join(","));
  }
  if (filters.sort !== "recent") {
    next.set("sort", filters.sort);
  }
  if (filters.archived) {
    next.set("archived", "1");
  }
  return next;
}

// Pages joined with duplicates removed: an edited song can move between pages.
export function joinPages<Item extends { id: string }>(
  pages: readonly { items: readonly Item[] }[],
): Item[] {
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        items.push(item);
      }
    }
  }
  return items;
}
