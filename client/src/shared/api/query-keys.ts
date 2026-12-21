export const queryKeyRoots = {
  session: ["session"],
  songs: ["songs"],
  dashboard: ["dashboard"],
  beats: ["beats"],
  ideas: ["ideas"],
  whatsapp: ["whatsapp"],
  takes: ["takes"],
  analysis: ["analysis"],
  mix: ["mix"],
  stems: ["stems"],
  ai: ["ai"],
  profile: ["profile"],
  jobs: ["jobs"],
  systemStatus: ["system-status"],
} as const;

export type QueryKeyRootName = keyof typeof queryKeyRoots;
export type QueryKeyRoot = (typeof queryKeyRoots)[QueryKeyRootName];
