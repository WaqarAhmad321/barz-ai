import type { StudioStepId } from "./studio-steps";

export interface GuideFacts {
  readonly beat_title: string | null;
  readonly has_main_take: boolean;
  readonly has_mix: boolean;
}

// One plain line for the step on screen: what it wants and what comes next.
export function stepGuide(step: StudioStepId, facts: GuideFacts): string {
  const { beat_title: beat } = facts;
  switch (step) {
    case "idea":
      return "Say what the song is about. Next, pick the beat you'll rap over.";
    case "beat":
      return beat === null
        ? "Pick the beat you'll rap over, or upload your own. No beat yet? You can still write and record."
        : "This is what you'll rap over. Check the tempo is right, then write your bars.";
    case "write":
      return beat === null
        ? "Write your bars: 16 make a full verse. Next, pick a beat and record them."
        : `Write your bars: 16 make a full verse. Next, record them over ${beat}.`;
    case "record":
      return beat === null
        ? "You're recording without a beat, so only your voice is saved. Pick a beat in Beat to rap over it."
        : `You're rapping over ${beat}. Your voice is saved on its own; the two are blended in Mix.`;
    case "stems":
      return "Optional: split a take or a track into vocals, drums, bass and the rest. Go to Mix if you don't need it.";
    case "mix":
      if (!facts.has_main_take) {
        return "Mix blends your voice with the beat. Record a main take first.";
      }
      return beat === null
        ? "Set the sound of your voice and render the mix. Next, master it in Release."
        : `Your voice and ${beat} become one track here. Set the levels, render it, then master it in Release.`;
    case "release":
      return facts.has_mix
        ? "Last step: master the mix so it plays loud and clean everywhere, then download your song."
        : "Release turns your mix into the finished song. Render a mix first.";
  }
}
