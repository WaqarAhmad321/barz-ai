import type { ClientSession } from "mongoose";
import type { HistoryEvent, HistoryType, SongBeat } from "@barz/shared";
import type { CoreServices } from "../../app.js";

// Modules built after songs plug in here at start, so songs never imports them and the
// dependency stays one way. A module that hasn't registered simply contributes nothing.

export interface BeatLookup {
  status: "ready" | "not_ready" | "archived";
}

export interface BeatLibrary {
  findBeat(userId: string, beatId: string): Promise<BeatLookup | null>;
  getBeatSummaries(userId: string, beatIds: readonly string[]): Promise<Map<string, SongBeat>>;
  markBeatUsed(userId: string, beatId: string): Promise<void>;
}

export interface HistoryCursor {
  at: Date;
  id: string;
}

// Items strictly older than `before`, newest first by (at, id), at most `limit` of them.
export type HistorySource = (
  userId: string,
  songId: string,
  page: { before: HistoryCursor | null; limit: number },
) => Promise<HistoryEvent[]>;

export type ExternalHistoryType = Extract<HistoryType, "suggestion" | "take" | "render">;

// The purge job calls these in this order; each removes only its module's data for the song.
export const SONG_DATA_MODULES = ["mix", "recordings", "ai", "stems"] as const;
export type SongDataModule = (typeof SONG_DATA_MODULES)[number];
export type SongDataDeleter = (
  userId: string,
  songId: string,
  session?: ClientSession,
) => Promise<void>;

interface Registry {
  beats: BeatLibrary | null;
  history: Map<ExternalHistoryType, HistorySource>;
  deleters: Map<SongDataModule, SongDataDeleter>;
}

const registries = new WeakMap<CoreServices, Registry>();

function registryOf(core: CoreServices): Registry {
  let registry = registries.get(core);
  if (registry === undefined) {
    registry = { beats: null, history: new Map(), deleters: new Map() };
    registries.set(core, registry);
  }
  return registry;
}

export function registerBeatLibrary(core: CoreServices, library: BeatLibrary): void {
  const registry = registryOf(core);
  if (registry.beats !== null) {
    throw new Error("A beat library is already registered with songs.");
  }
  registry.beats = library;
}

export function registerHistorySource(
  core: CoreServices,
  type: ExternalHistoryType,
  source: HistorySource,
): void {
  const registry = registryOf(core);
  if (registry.history.has(type)) {
    throw new Error(`A ${type} history source is already registered with songs.`);
  }
  registry.history.set(type, source);
}

export function registerSongDataDeleter(
  core: CoreServices,
  module: SongDataModule,
  deleter: SongDataDeleter,
): void {
  const registry = registryOf(core);
  if (registry.deleters.has(module)) {
    throw new Error(`The ${module} module already registered a song-data deleter.`);
  }
  registry.deleters.set(module, deleter);
}

export function beatLibraryOf(core: CoreServices): BeatLibrary | null {
  return registryOf(core).beats;
}

export function historySourcesOf(core: CoreServices): Map<ExternalHistoryType, HistorySource> {
  return registryOf(core).history;
}

export function songDataDeletersOf(core: CoreServices): SongDataDeleter[] {
  const { deleters } = registryOf(core);
  return SONG_DATA_MODULES.flatMap((module) => {
    const deleter = deleters.get(module);
    return deleter === undefined ? [] : [deleter];
  });
}
