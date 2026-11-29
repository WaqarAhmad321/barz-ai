import { z } from "zod";
import { readStored, removeStored, writeStored } from "@/shared/storage/device-storage";

export const CHUNK_RELOAD_KEY = "barz:chunk-reload";
const MARKER = "1";

const CHUNK_ERROR_MESSAGES = [
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "importing a module script failed",
  "unable to preload css",
];

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  return CHUNK_ERROR_MESSAGES.some((fragment) => message.includes(fragment));
}

export function hasChunkReloadMarker(): boolean {
  return readStored("session", CHUNK_RELOAD_KEY, z.literal(MARKER)) !== null;
}

export function reloadOnceForChunkError(reload: () => void): boolean {
  if (hasChunkReloadMarker()) {
    return false;
  }
  if (!writeStored("session", CHUNK_RELOAD_KEY, MARKER)) {
    return false;
  }
  reload();
  return true;
}

export function clearChunkReloadMarker(): void {
  removeStored("session", CHUNK_RELOAD_KEY);
}
