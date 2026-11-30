import type { SongMood } from "@barz/shared";

export type ComponentName = "flow" | "tempo" | "mood" | "energy" | "genre" | "freshness";

export interface MatchComponent {
  readonly name: ComponentName;
  readonly weight: number;
  readonly score: number;
  readonly reason: string;
}

export interface SongFacts {
  readonly syllables_per_bar: number | null;
  readonly band: { readonly min: number; readonly max: number };
  readonly bpm_min: number | null;
  readonly bpm_max: number | null;
  readonly moods: readonly SongMood[];
  readonly genres: readonly string[];
}

export interface BeatFacts {
  readonly bpm: number | null;
  readonly moods: readonly string[];
  readonly genres: readonly string[];
  readonly energy_mean: number | null;
  readonly other_songs: number;
}

const WEIGHTS: Record<ComponentName, number> = {
  flow: 30,
  tempo: 15,
  mood: 20,
  energy: 10,
  genre: 15,
  freshness: 10,
};
const NEUTRAL = 50;
const BEATS_PER_MEASURE_SECONDS = 240;
const FLOW_FALLOFF_SPS = 2;
const TEMPO_FALLOFF_BPM = 15;
const ENERGY_FALLOFF = 0.5;
export const DEFAULT_FLOW_BAND = { min: 4, max: 6 } as const;

const MOOD_ENERGY: Record<SongMood, number> = {
  aggressive: 0.8,
  hype: 0.8,
  motivational: 0.55,
  dark: 0.55,
  playful: 0.55,
  experimental: 0.55,
  storytelling: 0.55,
  introspective: 0.3,
  emotional: 0.3,
  romantic: 0.3,
  melancholic: 0.3,
  chill: 0.3,
};

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

// 100 inside [min, max], falling linearly to 0 at `falloff` outside it.
function bandScore(value: number, min: number, max: number, falloff: number): number {
  const distance = value < min ? min - value : value > max ? value - max : 0;
  return Math.max(0, 100 * (1 - distance / falloff));
}

function component(name: ComponentName, score: number, reason: string): MatchComponent {
  return { name, weight: WEIGHTS[name], score: Math.round(score), reason };
}

export function flowFit(song: SongFacts, beat: BeatFacts): MatchComponent {
  if (song.syllables_per_bar === null) {
    return component("flow", NEUTRAL, "Write a few bars to match on flow.");
  }
  if (beat.bpm === null) {
    return component("flow", NEUTRAL, "This beat's BPM isn't known yet.");
  }
  const rate = (song.syllables_per_bar * beat.bpm) / BEATS_PER_MEASURE_SECONDS;
  const readings = [
    { rate, label: "" },
    { rate: rate / 2, label: " in half time" },
  ];
  const best = readings
    .map((reading) => ({
      ...reading,
      score: bandScore(reading.rate, song.band.min, song.band.max, FLOW_FALLOFF_SPS),
    }))
    .reduce((a, b) => (b.score > a.score ? b : a));
  return component(
    "flow",
    best.score,
    `Your ${String(round(song.syllables_per_bar))}-syllable bars run at ${String(round(best.rate))} syllables a second at ${String(Math.round(beat.bpm))} BPM${best.label}.`,
  );
}

export function tempoFit(song: SongFacts, beat: BeatFacts): MatchComponent {
  if (song.bpm_min === null && song.bpm_max === null) {
    return component("tempo", NEUTRAL, "The brief has no BPM range.");
  }
  if (beat.bpm === null) {
    return component("tempo", NEUTRAL, "This beat's BPM isn't known yet.");
  }
  const min = song.bpm_min ?? 0;
  const max = song.bpm_max ?? Number.POSITIVE_INFINITY;
  const score = Math.max(
    ...[beat.bpm, beat.bpm / 2, beat.bpm * 2].map((bpm) =>
      bandScore(bpm, min, max, TEMPO_FALLOFF_BPM),
    ),
  );
  const wanted = `${String(song.bpm_min ?? "any")}–${String(song.bpm_max ?? "any")}`;
  return component(
    "tempo",
    score,
    `${String(Math.round(beat.bpm))} BPM against the brief's ${wanted}.`,
  );
}

export function moodFit(song: SongFacts, beat: BeatFacts): MatchComponent {
  if (song.moods.length === 0 || beat.moods.length === 0) {
    return component(
      "mood",
      NEUTRAL,
      song.moods.length === 0 ? "The brief has no mood." : "This beat has no mood tags.",
    );
  }
  const shared = song.moods.filter((mood) => beat.moods.includes(mood));
  return component(
    "mood",
    (shared.length / song.moods.length) * 100,
    shared.length === 0
      ? "None of the brief's moods."
      : `Shares ${shared.join(", ")} with the brief.`,
  );
}

export function energyFit(song: SongFacts, beat: BeatFacts): MatchComponent {
  if (song.moods.length === 0 || beat.energy_mean === null) {
    return component(
      "energy",
      NEUTRAL,
      song.moods.length === 0
        ? "The brief has no mood to set an energy."
        : "This beat's energy isn't measured yet.",
    );
  }
  const target = song.moods.reduce((sum, mood) => sum + MOOD_ENERGY[mood], 0) / song.moods.length;
  const distance = Math.abs(target - beat.energy_mean);
  return component(
    "energy",
    Math.max(0, 100 * (1 - distance / ENERGY_FALLOFF)),
    `Energy ${String(round(beat.energy_mean))} against ${String(round(target))} for the brief's moods.`,
  );
}

export function genreFit(song: SongFacts, beat: BeatFacts): MatchComponent {
  if (song.genres.length === 0 || beat.genres.length === 0) {
    return component(
      "genre",
      NEUTRAL,
      song.genres.length === 0 ? "Your profile has no genres." : "This beat has no genre tags.",
    );
  }
  const shared = beat.genres.filter((genre) => song.genres.includes(genre));
  return shared.length > 0
    ? component("genre", 100, `In your genres: ${shared.join(", ")}.`)
    : component("genre", 0, "Not one of your genres.");
}

export function freshness(beat: BeatFacts): MatchComponent {
  if (beat.other_songs === 0) return component("freshness", 100, "No other song uses this beat.");
  if (beat.other_songs === 1) return component("freshness", 40, "One other song uses this beat.");
  return component("freshness", 0, `${String(beat.other_songs)} other songs use this beat.`);
}

export function scoreBeat(
  song: SongFacts,
  beat: BeatFacts,
): { score: number; components: MatchComponent[] } {
  const components = [
    flowFit(song, beat),
    tempoFit(song, beat),
    moodFit(song, beat),
    energyFit(song, beat),
    genreFit(song, beat),
    freshness(beat),
  ];
  const score = components.reduce((sum, part) => sum + (part.score * part.weight) / 100, 0);
  return { score: Math.round(score * 10) / 10, components };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
