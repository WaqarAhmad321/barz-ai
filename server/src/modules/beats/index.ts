import type { CoreServices } from "../../app.js";
import { createBeatsRepository } from "./beats.repository.js";
import { createBeatsService } from "./beats.service.js";
import { createMatchesService } from "./matches.service.js";

export { registerBeatUsageCounter } from "./links.js";

function build(core: CoreServices) {
  const repo = createBeatsRepository(core.db);
  return { beats: createBeatsService(core, repo), matches: createMatchesService(core, repo) };
}

export type BeatsModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, BeatsModule>();

// One instance per app, shared by the beats router and the modules that read beats.
export function beatsModule(core: CoreServices): BeatsModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
