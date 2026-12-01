const CLICK_SECONDS = 0.03;
const BEAT_HZ = 1000;
const DOWNBEAT_HZ = 1600;
const BEAT_LEVEL = 0.35;
const DOWNBEAT_LEVEL = 0.6;

// Writes short decaying blips at each beat (louder and higher on downbeats) into one channel.
export function writeClicks(
  samples: Float32Array,
  sampleRate: number,
  beatsMs: readonly number[],
  downbeatsMs: readonly number[],
): void {
  const downbeats = new Set(downbeatsMs.map((ms) => Math.round(ms)));
  const length = Math.round(CLICK_SECONDS * sampleRate);
  for (const beatMs of beatsMs) {
    const accent = downbeats.has(Math.round(beatMs));
    const hz = accent ? DOWNBEAT_HZ : BEAT_HZ;
    const level = accent ? DOWNBEAT_LEVEL : BEAT_LEVEL;
    const start = Math.round((beatMs / 1000) * sampleRate);
    for (let offset = 0; offset < length && start + offset < samples.length; offset += 1) {
      const decay = 1 - offset / length;
      samples[start + offset] = level * decay * Math.sin((2 * Math.PI * hz * offset) / sampleRate);
    }
  }
}

export function clickBuffer(
  context: BaseAudioContext,
  durationSeconds: number,
  beatsMs: readonly number[],
  downbeatsMs: readonly number[],
): AudioBuffer {
  const buffer = context.createBuffer(
    1,
    Math.max(1, Math.ceil(durationSeconds * context.sampleRate)),
    context.sampleRate,
  );
  writeClicks(buffer.getChannelData(0), context.sampleRate, beatsMs, downbeatsMs);
  return buffer;
}
