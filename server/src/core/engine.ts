export type ScriptKind = "latin" | "urdu" | "mixed" | "none";

// The part of @barz/shared/engine's Engine that core relies on; the real engine satisfies it.
export interface LyricEngine {
  detectScript(text: string): ScriptKind;
  syllables(text: string): { count: number };
}

function notWired(): never {
  throw new Error("The lyric engine is not wired into the server yet.");
}

export const lyricEngineNotWired: LyricEngine = {
  detectScript: notWired,
  syllables: notWired,
};
