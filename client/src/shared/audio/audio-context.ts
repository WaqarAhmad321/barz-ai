let sharedContext: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  sharedContext ??= new AudioContext({ latencyHint: "interactive" });
  return sharedContext;
}

export async function resumeAudioContext(): Promise<AudioContext> {
  const context = getAudioContext();
  if (context.state === "suspended") {
    await context.resume();
  }
  return context;
}
