// The live engine's AudioWorklet processors live in public/live-processors.js (same origin, as the
// production CSP requires); these names and timings must match that file.
export const LIVE_PROCESSORS_URL = `${import.meta.env.BASE_URL}live-processors.js`;

export const PROCESSOR = {
  gate: "barz-gate",
  deEsser: "barz-deesser",
  ducker: "barz-ducker",
  limiter: "barz-limiter",
} as const;

export const DISPOSE_MESSAGE = "dispose";
const LIMITER_LOOKAHEAD_SECONDS = 0.005;

// The limiter delays its output by its lookahead, a whole number of samples.
export function limiterLatencySeconds(sampleRate: number): number {
  return Math.max(1, Math.round(LIMITER_LOOKAHEAD_SECONDS * sampleRate)) / sampleRate;
}

const loading = new WeakMap<BaseAudioContext, Promise<void>>();

export function loadLiveProcessors(context: BaseAudioContext): Promise<void> {
  const existing = loading.get(context);
  if (existing !== undefined) {
    return existing;
  }
  const load = context.audioWorklet.addModule(LIVE_PROCESSORS_URL);
  loading.set(context, load);
  load.catch(() => loading.delete(context));
  return load;
}
