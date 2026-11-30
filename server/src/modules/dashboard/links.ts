import type { ActivityItem } from "@barz/shared";
import type { CoreServices } from "../../app.js";

// Recordings, ai and mix plug their counts and recent events in at start, so the dashboard
// never imports them; a module that hasn't registered contributes zero and nothing.

// Distributes over the union, so each event kind keeps its own fields.
type WithoutTitle<Item> = Item extends unknown ? Omit<Item, "song_title"> : never;
export type DashboardActivity = WithoutTitle<ActivityItem>;

export interface DashboardSource {
  count?: (userId: string) => Promise<number>;
  recent: (userId: string, limit: number) => Promise<DashboardActivity[]>;
}

export type DashboardSourceName = "takes" | "suggestions" | "renders";

const registries = new WeakMap<CoreServices, Map<DashboardSourceName, DashboardSource>>();

function registryOf(core: CoreServices): Map<DashboardSourceName, DashboardSource> {
  let registry = registries.get(core);
  if (registry === undefined) {
    registry = new Map();
    registries.set(core, registry);
  }
  return registry;
}

export function registerDashboardSource(
  core: CoreServices,
  name: DashboardSourceName,
  source: DashboardSource,
): void {
  const registry = registryOf(core);
  if (registry.has(name)) {
    throw new Error(`A ${name} dashboard source is already registered.`);
  }
  registry.set(name, source);
}

export function dashboardSourcesOf(core: CoreServices): Map<DashboardSourceName, DashboardSource> {
  return registryOf(core);
}
