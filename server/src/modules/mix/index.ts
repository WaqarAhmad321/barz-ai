import type { CoreServices } from "../../app.js";
import { recordingsModule } from "../recordings/index.js";
import { createDspInfo } from "./dsp-info.js";
import { createEngineerFeedback } from "./engineer-feedback.js";
import { createMixRepository } from "./mix.repository.js";
import { createMixService } from "./mix.service.js";
import { createRendersRepository } from "./renders.repository.js";
import { createRenderService } from "./renders.service.js";

function build(core: CoreServices) {
  const dsp = createDspInfo(core);
  const repo = createMixRepository(core.db);
  const renderRepo = createRendersRepository(core.db);
  const feedback = createEngineerFeedback(core, repo, renderRepo, async (userId, songId) => {
    const takes = await recordingsModule(core).takes.listForSong(userId, songId);
    return new Map(takes.map((take) => [take.id, take.name]));
  });
  const renders = createRenderService(core, repo, renderRepo, dsp, {
    finished: (userId, render) => feedback.autoQueue(userId, render),
  });
  const mixes = createMixService(core, repo, dsp, {
    created: (userId, mix) => renders.queueStems(userId, mix),
  });
  return { dsp, repo, renderRepo, renders, mixes, feedback };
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
