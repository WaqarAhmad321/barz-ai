import type { EngineData } from "./data.js";
import { DATA_MANIFEST_HASH } from "./data-version.js";
import { RULES_VERSION } from "./weights.js";

const HASH_PREFIX = 8;
const RULES_ONLY = "rules";

/** Rules semver plus the first 8 hex characters of the shipped data manifest hash. */
export const ENGINE_VERSION = `${RULES_VERSION}+${DATA_MANIFEST_HASH.slice(0, HASH_PREFIX)}`;

export function engineVersionFor(data: EngineData | null): string {
  return `${RULES_VERSION}+${data === null ? RULES_ONLY : data.manifestHash.slice(0, HASH_PREFIX)}`;
}
