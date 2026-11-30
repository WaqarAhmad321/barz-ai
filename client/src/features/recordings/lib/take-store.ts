import type { TakeMetadata } from "@barz/shared";

const DB_NAME = "barz-recordings";
const DB_VERSION = 1;
const TAKES = "takes";
const CHUNKS = "chunks";
const KEEP_NEWEST = 3;
const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StoredTake {
  readonly key: string;
  readonly song_id: string;
  readonly sample_rate: number;
  readonly metadata: TakeMetadata;
  readonly saved_at: number;
}

interface StoredChunk {
  readonly key: string;
  readonly index: number;
  readonly data: Float32Array;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed."));
    };
  });
}

let opening: Promise<IDBDatabase> | null = null;

// A recording survives a crash or a failed upload: frames are appended here about every second.
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(TAKES, { keyPath: "key" });
      db.createObjectStore(CHUNKS, { keyPath: ["key", "index"] }).createIndex("by_key", "key");
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error ?? new Error("IndexedDB is unavailable."));
    };
  });
  return opening;
}

export async function storageAvailable(): Promise<boolean> {
  try {
    await open();
    return true;
  } catch {
    return false;
  }
}

export async function saveTakeMeta(take: StoredTake): Promise<void> {
  const db = await open();
  await done(db.transaction(TAKES, "readwrite").objectStore(TAKES).put(take));
}

export async function appendChunk(key: string, index: number, data: Float32Array): Promise<void> {
  const db = await open();
  const chunk: StoredChunk = { key, index, data };
  await done(db.transaction(CHUNKS, "readwrite").objectStore(CHUNKS).put(chunk));
}

export async function loadChunks(key: string): Promise<Float32Array[]> {
  const db = await open();
  const rows: unknown[] = await done(
    db.transaction(CHUNKS).objectStore(CHUNKS).index("by_key").getAll(key),
  );
  return rows
    .flatMap((row) =>
      typeof row === "object" &&
      row !== null &&
      "index" in row &&
      "data" in row &&
      row.data instanceof Float32Array
        ? [{ index: Number(row.index), data: row.data }]
        : [],
    )
    .sort((a, b) => a.index - b.index)
    .map((row) => row.data);
}

export async function removeTake(key: string): Promise<void> {
  const db = await open();
  const transaction = db.transaction([TAKES, CHUNKS], "readwrite");
  transaction.objectStore(TAKES).delete(key);
  const chunks = transaction.objectStore(CHUNKS);
  const keys: IDBValidKey[] = await done(chunks.index("by_key").getAllKeys(key));
  for (const chunkKey of keys) {
    chunks.delete(chunkKey);
  }
}

function isStoredTake(value: unknown): value is StoredTake {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    "song_id" in value &&
    "saved_at" in value
  );
}

// Unsaved recordings for a song, newest first; anything past a week or the newest three goes.
export async function unsavedTakes(songId: string, now: number): Promise<StoredTake[]> {
  const db = await open();
  const all = (await done(db.transaction(TAKES).objectStore(TAKES).getAll())).filter(isStoredTake);
  const sorted = all.sort((a, b) => b.saved_at - a.saved_at);
  for (const [position, take] of sorted.entries()) {
    if (position >= KEEP_NEWEST || now - take.saved_at > KEEP_DAYS * DAY_MS) {
      await removeTake(take.key);
    }
  }
  return sorted.filter(
    (take, position) =>
      position < KEEP_NEWEST &&
      now - take.saved_at <= KEEP_DAYS * DAY_MS &&
      take.song_id === songId,
  );
}
