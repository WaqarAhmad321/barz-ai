import type { CoreServices } from "../../app.js";
import { createStemsJobs } from "./stems.jobs.js";
import { createStemsRepository } from "./stems.repository.js";
import { createStemsService } from "./stems.service.js";

function build(core: CoreServices) {
  const repo = createStemsRepository(core.db);
  const jobs = createStemsJobs(core, repo);
  return { jobs, stems: createStemsService(core, repo, jobs) };
}

export type StemsModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, StemsModule>();

// One instance per app, shared by the stems router and its jobs.
export function stemsModule(core: CoreServices): StemsModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
