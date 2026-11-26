import { removeStored, storedKeys } from "@/shared/storage/device-storage";

const DRAFT_KEY_PREFIX = "barz:draft:";

function draftOwner(key: string): string | null {
  if (!key.startsWith(DRAFT_KEY_PREFIX)) {
    return null;
  }
  const [owner] = key.slice(DRAFT_KEY_PREFIX.length).split(":");
  return owner ?? null;
}

export function removeDraftCopiesOf(userId: string): void {
  for (const key of storedKeys("local")) {
    if (draftOwner(key) === userId) {
      removeStored("local", key);
    }
  }
}

export function removeDraftCopiesExcept(userId: string): void {
  for (const key of storedKeys("local")) {
    const owner = draftOwner(key);
    if (owner !== null && owner !== userId) {
      removeStored("local", key);
    }
  }
}
