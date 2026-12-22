import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const SAMPLE_RATE = 48_000;

function wav(samples: Float32Array): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), index * 2);
  });
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

// A click every beat at the tempo, accented every fourth beat.
export function clickTrack(bpm: number, seconds: number): Buffer {
  const samples = new Float32Array(SAMPLE_RATE * seconds);
  const period = Math.round((60 / bpm) * SAMPLE_RATE);
  const length = Math.round(0.02 * SAMPLE_RATE);
  for (let start = 0, beat = 0; start < samples.length; start += period, beat += 1) {
    const level = beat % 4 === 0 ? 0.9 : 0.5;
    for (let offset = 0; offset < length && start + offset < samples.length; offset += 1) {
      samples[start + offset] =
        level * (1 - offset / length) * Math.sin((2 * Math.PI * 1500 * offset) / SAMPLE_RATE);
    }
  }
  return wav(samples);
}

// Voice-like syllables: short vowel tones with a pitch glide, four to a beat at 90 BPM.
export function voiceLike(seconds: number): Buffer {
  const samples = new Float32Array(SAMPLE_RATE * seconds);
  const syllable = Math.round((60 / 90 / 2) * SAMPLE_RATE);
  for (let start = 0, index = 0; start < samples.length; start += syllable, index += 1) {
    const pitch = 160 + (index % 5) * 15;
    const length = Math.round(syllable * 0.7);
    for (let offset = 0; offset < length && start + offset < samples.length; offset += 1) {
      const t = offset / SAMPLE_RATE;
      const envelope = Math.sin((Math.PI * offset) / length);
      samples[start + offset] =
        0.4 *
        envelope *
        (Math.sin(2 * Math.PI * pitch * t) + 0.4 * Math.sin(2 * Math.PI * pitch * 2 * t));
    }
  }
  return wav(samples);
}

function samplesOf(buffer: Buffer): Float32Array {
  const count = (buffer.length - 44) / 2;
  const samples = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    samples[index] = buffer.readInt16LE(44 + index * 2) / 32_767;
  }
  return samples;
}

// A short "song" for the splitter: the 90 BPM click as its drums under the voice-like syllables.
export function songLike(seconds: number): Buffer {
  const drums = samplesOf(clickTrack(90, seconds));
  const voice = samplesOf(voiceLike(seconds));
  return wav(drums.map((sample, index) => 0.6 * sample + 0.8 * (voice[index] ?? 0)));
}

// Chrome's fake microphone reads a WAV file named on the command line, before any test runs.
export function fakeMicrophoneFile(): string {
  const directory = path.resolve(import.meta.dirname, "..", "..", "test-results", "fixtures");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "fake-mic-voice.wav");
  writeFileSync(file, voiceLike(30));
  return file;
}

// A steady tone in bursts with silence between them: its level can be measured, and anything
// added to the recording would fill the silence.
export function fakeToneFile(): string {
  const directory = path.resolve(import.meta.dirname, "..", "..", "test-results", "fixtures");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "fake-mic-tone.wav");
  const samples = Float32Array.from({ length: SAMPLE_RATE * 10 }, (_, index) =>
    index % SAMPLE_RATE < SAMPLE_RATE / 2
      ? 0.1 * Math.sin((2 * Math.PI * 440 * index) / SAMPLE_RATE)
      : 0,
  );
  writeFileSync(file, wav(samples));
  return file;
}
