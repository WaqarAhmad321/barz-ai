import type { CoreServices } from "../../app.js";

// The account-deletion cascade calls each module's deleter in this order.
export const USER_DATA_MODULES = [
  "profile",
  "songs",
  "ai",
  "beats",
  "recordings",
  "analysis",
  "mix",
  "ideas",
  "whatsapp",
  "stems",
] as const;
export type UserDataModule = (typeof USER_DATA_MODULES)[number];

// Deletes only the module's own documents for the user, and succeeds unchanged when run twice.
export type UserDataDeleter = (userId: string) => Promise<void>;

export interface RegisteredDeleter {
  module: UserDataModule;
  deleter: UserDataDeleter;
}

const registries = new WeakMap<CoreServices, Map<UserDataModule, UserDataDeleter>>();

function registryOf(core: CoreServices): Map<UserDataModule, UserDataDeleter> {
  let registry = registries.get(core);
  if (registry === undefined) {
    registry = new Map();
    registries.set(core, registry);
  }
  return registry;
}

export function registerUserDataDeleter(
  core: CoreServices,
  module: UserDataModule,
  deleter: UserDataDeleter,
): void {
  const registry = registryOf(core);
  if (registry.has(module)) {
    throw new Error(`The ${module} module already registered a user-data deleter.`);
  }
  registry.set(module, deleter);
}

export function userDataDeleters(core: CoreServices): RegisteredDeleter[] {
  const registry = registryOf(core);
  return USER_DATA_MODULES.flatMap((module) => {
    const deleter = registry.get(module);
    return deleter === undefined ? [] : [{ module, deleter }];
  });
}

export function modulesWithoutDeleter(core: CoreServices): UserDataModule[] {
  const registry = registryOf(core);
  return USER_DATA_MODULES.filter((module) => !registry.has(module));
}
