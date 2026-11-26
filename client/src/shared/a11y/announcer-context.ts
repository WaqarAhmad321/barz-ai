import { createContext, use } from "react";

export type Politeness = "polite" | "assertive";
export type Announce = (message: string, politeness?: Politeness) => void;

export const AnnouncerContext = createContext<Announce | null>(null);

export function useAnnounce(): Announce {
  const announce = use(AnnouncerContext);
  if (announce === null) {
    throw new Error("useAnnounce needs an AnnouncerProvider above it.");
  }
  return announce;
}
