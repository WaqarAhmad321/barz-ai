import type { CoreServices } from "../../app.js";
import { createBeatsRepository } from "./beats.repository.js";
import { createBeatsService } from "./beats.service.js";
import { createBeatImports } from "./import.js";
import { createMatchesService } from "./matches.service.js";

export { registerBeatUsageCounter } from "./links.js";
export {
  IMPORT_FAILURE_REASONS,
  isYoutubeUrl,
  YoutubeImportOffError,
  type ImportFailureReason,
  type ImportRequest,
  type StoredAudioFields,
} from "./import.js";

function build(core: CoreServices) {
  const repo = createBeatsRepository(core.db);
  const beats = createBeatsService(core, repo);
  return {
    beats,
    matches: createMatchesService(core, repo),
    imports: createBeatImports({ core, repo, beats }),
  };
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
