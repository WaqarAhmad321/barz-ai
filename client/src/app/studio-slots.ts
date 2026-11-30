import { lazy } from "react";
import type { StudioSlots } from "@/shared/studio/slots";

const lyricTools = () => import("@/features/lyric-tools");
const cowriter = () => import("@/features/cowriter");

// Every slot loads its feature's chunk the first time a studio shows it.
export const studioSlots: StudioSlots = {
  LyricAnalyzer: lazy(() => lyricTools().then((module) => ({ default: module.LyricAnalyzer }))),
  BarDecor: lazy(() => lyricTools().then((module) => ({ default: module.BarDecor }))),
  BarMeta: lazy(() => lyricTools().then((module) => ({ default: module.BarMeta }))),
  EditorLegend: lazy(() => lyricTools().then((module) => ({ default: module.EditorLegend }))),
  FlowPane: lazy(() => lyricTools().then((module) => ({ default: module.FlowPane }))),
  CowriterPane: lazy(() => cowriter().then((module) => ({ default: module.CowriterPane }))),
};
