import type { CoreServices } from "../../app.js";

// Mix registers how it uses takes at start, so recordings never imports it. Without mix, no take
// is in a mix and there is nothing to clean up.
export interface MixTakeHooks {
  countMixesUsingTake(userId: string, takeId: string): Promise<number>;
  removeTakeFromMix(userId: string, takeId: string): Promise<void>;
}

const registries = new WeakMap<CoreServices, MixTakeHooks>();

export function registerMixTakeHooks(core: CoreServices, hooks: MixTakeHooks): void {
  if (registries.has(core)) {
    throw new Error("Mix take hooks are already registered with recordings.");
  }
  registries.set(core, hooks);
}

export function mixTakeHooks(core: CoreServices): MixTakeHooks {
  return (
    registries.get(core) ?? {
      countMixesUsingTake: () => Promise.resolve(0),
      removeTakeFromMix: () => Promise.resolve(),
    }
  );
}
