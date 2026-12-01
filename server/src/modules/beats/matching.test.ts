import { describe, expect, it } from "vitest";
import { effectiveValues, titleFromFileName } from "./beats.service.js";
import {
  DEFAULT_FLOW_BAND,
  energyFit,
  flowFit,
  freshness,
  genreFit,
  median,
  moodFit,
  scoreBeat,
  tempoFit,
  type BeatFacts,
  type SongFacts,
} from "./matching.js";

const song: SongFacts = {
  syllables_per_bar: 12,
  band: DEFAULT_FLOW_BAND,
  bpm_min: 88,
  bpm_max: 96,
  moods: ["aggressive"],
  genres: ["desi_hip_hop"],
};
const beat: BeatFacts = {
  bpm: 92,
  moods: ["aggressive"],
  genres: ["desi_hip_hop"],
  energy_mean: 0.8,
  other_songs: 0,
};

describe("beat matching rules", () => {
  it("scores flow inside the band, falling to zero 2 syllables a second outside", () => {
    expect(flowFit(song, beat).score).toBe(100);
    expect(flowFit(song, beat).reason).toBe(
      "Your 12-syllable bars run at 4.6 syllables a second at 92 BPM.",
    );
    expect(flowFit({ ...song, syllables_per_bar: 20 }, { ...beat, bpm: 120 }).reason).toContain(
      "in half time",
    );
    expect(flowFit({ ...song, syllables_per_bar: 4 }, { ...beat, bpm: 60 }).score).toBe(0);
    expect(flowFit({ ...song, syllables_per_bar: null }, beat).score).toBe(50);
  });

  it("gives full tempo fit at half or double the range and neutral without one", () => {
    expect(tempoFit(song, { ...beat, bpm: 184 }).score).toBe(100);
    expect(tempoFit(song, { ...beat, bpm: 46 }).score).toBe(100);
    expect(tempoFit(song, { ...beat, bpm: 103.5 }).score).toBe(50);
    expect(tempoFit({ ...song, bpm_min: null, bpm_max: null }, beat).score).toBe(50);
  });

  it("scores mood share, energy distance, genre overlap and freshness", () => {
    expect(moodFit({ ...song, moods: ["aggressive", "dark"] }, beat).score).toBe(50);
    expect(moodFit(song, { ...beat, moods: [] }).score).toBe(50);
    expect(energyFit(song, beat).score).toBe(100);
    expect(energyFit(song, { ...beat, energy_mean: 0.3 }).score).toBe(0);
    expect(genreFit(song, { ...beat, genres: ["trap"] }).score).toBe(0);
    expect(genreFit({ ...song, genres: [] }, beat).score).toBe(50);
    expect([0, 1, 2].map((other_songs) => freshness({ ...beat, other_songs }).score)).toEqual([
      100, 40, 0,
    ]);
  });

  it("weights the components into one total", () => {
    const perfect = scoreBeat(song, beat);
    expect(perfect.score).toBe(100);
    expect(perfect.components.map((part) => part.weight).reduce((a, b) => a + b, 0)).toBe(100);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("beat values", () => {
  it("prefers the confirmed BPM and key over the detected ones", () => {
    const detected = { pitch_class: 9, mode: "minor" as const, confidence: 0.7 };
    expect(
      effectiveValues({
        bpm_detected: 70,
        bpm_confirmed: null,
        key_detected: detected,
        key_confirmed: null,
      }),
    ).toEqual({
      bpm: 70,
      key: { pitch_class: 9, mode: "minor" },
    });
    expect(
      effectiveValues({
        bpm_detected: 70,
        bpm_confirmed: 140,
        key_detected: detected,
        key_confirmed: { pitch_class: 0, mode: "major" },
      }),
    ).toEqual({ bpm: 140, key: { pitch_class: 0, mode: "major" } });
  });

  it("titles an upload from its file name", () => {
    expect(titleFromFileName("Night Drive.wav")).toBe("Night Drive");
    expect(titleFromFileName("a\u0007b.mp3")).toBe("ab");
    expect(titleFromFileName(null)).toBe("Untitled beat");
    expect(titleFromFileName(`${"x".repeat(200)}.wav`)).toHaveLength(120);
  });
});
