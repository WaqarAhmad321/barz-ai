import type { CoreServices } from "../../app.js";
import { createDspInfo } from "./dsp-info.js";
import { createMixRepository } from "./mix.repository.js";
import { createMixService } from "./mix.service.js";
import { createRendersRepository } from "./renders.repository.js";
import { createRenderService } from "./renders.service.js";

function build(core: CoreServices) {
  const dsp = createDspInfo(core);
  const repo = createMixRepository(core.db);
  const renderRepo = createRendersRepository(core.db);
  const renders = createRenderService(core, repo, renderRepo, dsp);
  const mixes = createMixService(core, repo, dsp, {
    created: (userId, mix) => renders.queueStems(userId, mix),
  });
  return { dsp, repo, renderRepo, renders, mixes };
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
