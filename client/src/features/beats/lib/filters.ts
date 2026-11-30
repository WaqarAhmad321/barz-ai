// The library's filters live in the address, so a reload or a shared link keeps them.
export const FILTER_KEYS = [
  "q",
  "bpm_min",
  "bpm_max",
  "include_half_double",
  "key",
  "mode",
  "moods",
  "genres",
  "tags",
  "archived",
  "sort",
  "order",
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

export function filtersFrom(search: URLSearchParams): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = search.get(key)?.trim();
    if (value !== undefined && value !== "") {
      params[key] = value;
    }
  }
  return params;
}

export function withFilter(
  search: URLSearchParams,
  key: FilterKey,
  value: string | null,
): URLSearchParams {
  const next = new URLSearchParams(search);
  if (value === null || value.trim() === "") {
    next.delete(key);
  } else {
    next.set(key, value);
  }
  return next;
}

// Toggles one value in a comma-separated list filter such as moods.
export function toggledList(current: string | undefined, value: string): string | null {
  const values = new Set((current ?? "").split(",").filter((item) => item !== ""));
  if (values.has(value)) {
    values.delete(value);
  } else {
    values.add(value);
  }
  return values.size === 0 ? null : [...values].join(",");
}

export function hasFilters(params: Readonly<Record<string, string>>): boolean {
  return Object.keys(params).some((key) => key !== "sort" && key !== "order");
}
