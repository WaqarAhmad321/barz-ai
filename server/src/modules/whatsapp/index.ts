import type { CoreServices } from "../../app.js";
import { createWhatsappRepository } from "./whatsapp.repository.js";
import { createWhatsappService } from "./whatsapp.service.js";

function build(core: CoreServices) {
  return createWhatsappService(core, createWhatsappRepository(core.db));
}

export type WhatsappModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, WhatsappModule>();

// One instance per app, shared by the whatsapp routers and the modules that call whatsapp.
export function whatsappModule(core: CoreServices): WhatsappModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
