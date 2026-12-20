import type { CoreServices } from "../../app.js";
import { createIdeasRepository } from "./ideas.repository.js";
import { createIdeasService } from "./ideas.service.js";

export type { NewIdeaInput } from "./ideas.service.js";

function build(core: CoreServices) {
  return createIdeasService(core, createIdeasRepository(core.db));
}

export type IdeasModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, IdeasModule>();

// One instance per app, shared by the ideas router and the modules that call ideas.
export function ideasModule(core: CoreServices): IdeasModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
