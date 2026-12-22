// The take editor's edit: regions of one take placed on the beat's timeline. Everything is in whole
// samples, so a cut or a move is exact and an untouched region stays on the sample it was recorded.
// Timeline positions count from the beat's first sample and can be negative (a count-in).

export interface Region {
  readonly id: number;
  readonly start: number;
  // Where the region begins inside the take's audio.
  readonly source: number;
  readonly length: number;
  readonly gain_db: number;
  readonly muted: boolean;
}

export interface TakeSpan {
  // The timeline position of the take's first sample.
  readonly start: number;
  readonly length: number;
}

export interface Bounds {
  readonly start: number;
  readonly end: number;
}

export interface Edit {
  readonly take: TakeSpan;
  readonly bounds: Bounds;
  // In stacking order: the last region was moved last and wins where regions overlap.
  readonly regions: readonly Region[];
  readonly next_id: number;
}

export const GAIN_MIN_DB = -24;
export const GAIN_MAX_DB = 12;
export const MIN_REGION_SAMPLES = 960;

export function regionEnd(region: Region): number {
  return region.start + region.length;
}

export function createEdit(take: TakeSpan, bounds: Bounds): Edit {
  return {
    take,
    bounds,
    regions: [
      { id: 1, start: take.start, source: 0, length: take.length, gain_db: 0, muted: false },
    ],
    next_id: 2,
  };
}

export function findRegion(edit: Edit, id: number | null): Region | null {
  return edit.regions.find((region) => region.id === id) ?? null;
}

// How far a region sits from where it was recorded; positive is later.
export function movedBy(edit: Edit, region: Region): number {
  return region.start - region.source - edit.take.start;
}

export function inTimeOrder(edit: Edit): Region[] {
  return [...edit.regions].sort((a, b) => a.start - b.start || a.id - b.id);
}

export function topRegionAt(edit: Edit, position: number): Region | null {
  return (
    edit.regions.findLast((region) => position >= region.start && position < regionEnd(region)) ??
    null
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

const REGION_FIELDS = ["start", "source", "length", "gain_db", "muted"] as const;

// An edit that changes nothing returns the same object, so it leaves no empty undo step.
function withRegion(edit: Edit, id: number, change: (region: Region) => Region): Edit {
  const region = findRegion(edit, id);
  if (region === null) {
    return edit;
  }
  const next = change(region);
  return REGION_FIELDS.every((field) => next[field] === region[field])
    ? edit
    : { ...edit, regions: edit.regions.map((item) => (item.id === id ? next : item)) };
}

function onTop(edit: Edit, id: number): Edit {
  const region = findRegion(edit, id);
  return region === null
    ? edit
    : { ...edit, regions: [...edit.regions.filter((item) => item.id !== id), region] };
}

export interface SplitResult {
  readonly edit: Edit;
  readonly right_id: number;
}

// Cuts one region in two at a timeline position; null when a piece would be too short to hold.
export function splitRegion(edit: Edit, id: number, position: number): SplitResult | null {
  const at = Math.round(position);
  const region = findRegion(edit, id);
  if (
    region === null ||
    at - region.start < MIN_REGION_SAMPLES ||
    regionEnd(region) - at < MIN_REGION_SAMPLES
  ) {
    return null;
  }
  const leftLength = at - region.start;
  const left = { ...region, length: leftLength };
  const right = {
    ...region,
    id: edit.next_id,
    start: at,
    source: region.source + leftLength,
    length: region.length - leftLength,
  };
  return {
    edit: {
      ...edit,
      regions: edit.regions.flatMap((item) => (item.id === id ? [left, right] : [item])),
      next_id: edit.next_id + 1,
    },
    right_id: right.id,
  };
}

export function deleteRegion(edit: Edit, id: number): Edit {
  const regions = edit.regions.filter((region) => region.id !== id);
  return regions.length === edit.regions.length ? edit : { ...edit, regions };
}

export function moveRegion(edit: Edit, id: number, start: number): Edit {
  const moved = withRegion(edit, id, (region) => ({
    ...region,
    start: Math.round(clamp(start, edit.bounds.start, edit.bounds.end - region.length)),
  }));
  return moved === edit ? edit : onTop(moved, id);
}

// Dragging an edge shows less or more of the take; the audio itself stays where it is in time.
export function trimStart(edit: Edit, id: number, start: number): Edit {
  return withRegion(edit, id, (region) => {
    const earliest = Math.max(edit.bounds.start, region.start - region.source);
    const next = Math.round(clamp(start, earliest, regionEnd(region) - MIN_REGION_SAMPLES));
    const delta = next - region.start;
    return {
      ...region,
      start: next,
      source: region.source + delta,
      length: region.length - delta,
    };
  });
}

export function trimEnd(edit: Edit, id: number, end: number): Edit {
  return withRegion(edit, id, (region) => {
    const latest = Math.min(edit.bounds.end, region.start + (edit.take.length - region.source));
    const next = Math.round(clamp(end, region.start + MIN_REGION_SAMPLES, latest));
    return { ...region, length: next - region.start };
  });
}

// The copy goes right after the original; null when there is no room left on the timeline.
export function duplicateRegion(
  edit: Edit,
  id: number,
): { readonly edit: Edit; readonly copy_id: number } | null {
  const region = findRegion(edit, id);
  if (region === null || regionEnd(region) + region.length > edit.bounds.end) {
    return null;
  }
  const copy = { ...region, id: edit.next_id, start: regionEnd(region) };
  return {
    edit: { ...edit, regions: [...edit.regions, copy], next_id: edit.next_id + 1 },
    copy_id: copy.id,
  };
}

export function setRegionGain(edit: Edit, id: number, gainDb: number): Edit {
  return withRegion(edit, id, (region) => ({
    ...region,
    gain_db: clamp(gainDb, GAIN_MIN_DB, GAIN_MAX_DB),
  }));
}

export function toggleRegionMute(edit: Edit, id: number): Edit {
  return withRegion(edit, id, (region) => ({ ...region, muted: !region.muted }));
}
