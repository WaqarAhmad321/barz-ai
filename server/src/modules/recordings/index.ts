import type { CoreServices } from "../../app.js";
import { createTakesRepository } from "./takes.repository.js";
import { createTakesService } from "./takes.service.js";

export { registerMixTakeHooks } from "./links.js";

function build(core: CoreServices) {
  const repo = createTakesRepository(core.db);
  return { repo, takes: createTakesService(core, repo) };
}

export type RecordingsModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, RecordingsModule>();

// One instance per app, shared by the recordings router and the modules that read takes.
export function recordingsModule(core: CoreServices): RecordingsModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
