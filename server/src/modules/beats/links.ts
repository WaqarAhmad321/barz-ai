import type { CoreServices } from "../../app.js";

// Recordings and mix count what was made on a beat; they plug in at start so beats never
// imports them. A module that hasn't registered counts zero.
export type BeatUsageSource = "takes" | "mixes";
export type BeatUsageCounter = (userId: string, beatId: string) => Promise<number>;

const registries = new WeakMap<CoreServices, Map<BeatUsageSource, BeatUsageCounter>>();

function registryOf(core: CoreServices): Map<BeatUsageSource, BeatUsageCounter> {
  let registry = registries.get(core);
  if (registry === undefined) {
    registry = new Map();
    registries.set(core, registry);
  }
  return registry;
}

export function registerBeatUsageCounter(
  core: CoreServices,
  source: BeatUsageSource,
  counter: BeatUsageCounter,
): void {
  const registry = registryOf(core);
  if (registry.has(source)) {
    throw new Error(`A ${source} usage counter is already registered with beats.`);
  }
  registry.set(source, counter);
}

export async function countBeatUsage(
  core: CoreServices,
  source: BeatUsageSource,
  userId: string,
  beatId: string,
) {
  return (await registryOf(core).get(source)?.(userId, beatId)) ?? 0;
}
