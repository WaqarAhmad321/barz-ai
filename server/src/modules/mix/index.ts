import type { CoreServices } from "../../app.js";
import { createDspInfo } from "./dsp-info.js";
import { createMixRepository } from "./mix.repository.js";
import { createMixService } from "./mix.service.js";

function build(core: CoreServices) {
  const dsp = createDspInfo(core);
  const repo = createMixRepository(core.db);
  return { dsp, repo, mixes: createMixService(core, repo, dsp) };
}

export type MixModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, MixModule>();

// One instance per app, shared by the mix router and the modules that ask about mixes.
export function mixModule(core: CoreServices): MixModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
