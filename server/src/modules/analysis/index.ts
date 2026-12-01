import type { CoreServices } from "../../app.js";
import { createAnalysisRepository } from "./analysis.repository.js";
import { createAnalysisService, type AnalysisService } from "./analysis.service.js";

export { registerFeedbackGate } from "./feedback.js";
export { registerAudioSubject } from "./subjects.js";
export type { AudioSubjectAdapter, BeatSummary, IngestApplied, LoadedSubject } from "./subjects.js";

const modules = new WeakMap<CoreServices, AnalysisService>();

// One instance per app, shared by the analysis router and the modules that own audio.
export function analysisModule(core: CoreServices): AnalysisService {
  let module = modules.get(core);
  if (module === undefined) {
    module = createAnalysisService(core, createAnalysisRepository(core.db));
    modules.set(core, module);
  }
  return module;
}
