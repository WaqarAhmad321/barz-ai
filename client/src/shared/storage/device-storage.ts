import type { z } from "zod";

type StorageArea = "local" | "session";

function storageArea(area: StorageArea): Storage | null {
  try {
    return area === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readStored<Schema extends z.ZodType>(
  area: StorageArea,
  key: string,
  schema: Schema,
): z.infer<Schema> | null {
  try {
    const raw = storageArea(area)?.getItem(key) ?? null;
    if (raw === null) {
      return null;
    }
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeStored(area: StorageArea, key: string, value: string): boolean {
  try {
    const storage = storageArea(area);
    if (storage === null) {
      return false;
    }
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStored(area: StorageArea, key: string): void {
  try {
    storageArea(area)?.removeItem(key);
  } catch {
    return;
  }
}

export function storedKeys(area: StorageArea): string[] {
  try {
    const storage = storageArea(area);
    if (storage === null) {
      return [];
    }
    return Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
      (key): key is string => key !== null,
    );
  } catch {
    return [];
  }
}
