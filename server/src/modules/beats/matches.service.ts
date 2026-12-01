import type { AiRankedBeatList, BeatMatchList } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ConflictError } from "../../core/http/errors.js";
import { lyricEngine } from "../../core/text/lyric-engine.js";
import { aiModule } from "../ai/index.js";
import { analysisModule } from "../analysis/index.js";
import { createProfileService } from "../profile/profile.service.js";
import { songsModule } from "../songs/index.js";
import type { BeatRecord, BeatsRepository } from "./beats.repository.js";
import { toBeatDto } from "./beats.service.js";
import { DEFAULT_FLOW_BAND, median, scoreBeat, type SongFacts } from "./matching.js";

const AI_RANK_COUNT = 20;

function newestFirst(a: BeatRecord, b: BeatRecord): number {
  return b.created_at.getTime() - a.created_at.getTime() || (a.id < b.id ? 1 : -1);
}

export function createMatchesService(core: CoreServices, repo: BeatsRepository) {
  const songs = songsModule(core);
  const profiles = createProfileService(core);
  const takeAnalysis = analysisModule(core).takes;

  async function songFacts(userId: string, songId: string) {
    const song = await songs.songs.get(userId, songId);
    const [{ draft }, profile, engine, delivery] = await Promise.all([
      songs.getDraft(userId, songId),
      profiles.getProfile(userId),
      lyricEngine(),
      takeAnalysis.deliveryProfile(userId),
    ]);
    // The artist's own delivered rate (median ± 1) replaces the usual band once it exists.
    const profileRate = delivery?.delivered_rate ?? null;
    const analysis = engine.analyzeLyrics(draft, { bpm: null });
    const syllables = analysis.sections.flatMap((section) =>
      section.bars.filter((bar) => bar.text.trim() !== "").map((bar) => bar.syllables.count),
    );
    const facts: SongFacts = {
      syllables_per_bar: median(syllables),
      band:
        profileRate === null ? DEFAULT_FLOW_BAND : { min: profileRate - 1, max: profileRate + 1 },
      bpm_min: song.brief.bpm_min,
      bpm_max: song.brief.bpm_max,
      moods: song.brief.moods,
      genres: profile.genres,
    };
    return { song, draft, facts };
  }

  async function ranked(userId: string, songId: string) {
    const { song, draft, facts } = await songFacts(userId, songId);
    const candidates = await repo.candidates(userId);
    const counts = await songs.countSongsByBeat(
      userId,
      candidates.map((beat) => beat.id),
    );
    const scored = candidates
      .map((beat) => {
        const others = (counts.get(beat.id) ?? 0) - (song.beat?.id === beat.id ? 1 : 0);
        return {
          beat,
          ...scoreBeat(facts, {
            bpm: beat.bpm,
            moods: beat.moods,
            genres: beat.genres,
            energy_mean: beat.energy_mean,
            other_songs: Math.max(0, others),
          }),
        };
      })
      .sort((a, b) => b.score - a.score || newestFirst(a.beat, b.beat));
    return { song, draft, facts, scored };
  }

  return {
    async matches(userId: string, songId: string, limit: number): Promise<BeatMatchList> {
      const { scored } = await ranked(userId, songId);
      return {
        items: scored.slice(0, limit).map((entry) => ({
          beat: toBeatDto(entry.beat),
          score: entry.score,
          components: entry.components,
        })),
      };
    },

    async aiRank(userId: string, songId: string): Promise<AiRankedBeatList> {
      const { song, draft, facts, scored } = await ranked(userId, songId);
      const top = scored.slice(0, AI_RANK_COUNT);
      if (top.length === 0) {
        throw new ConflictError(
          "no_candidates",
          "There are no ready beats to rank. Upload one first.",
        );
      }
      const ranking = await aiModule(core).rankBeats(
        userId,
        {
          title: song.title,
          brief: song.brief,
          bars: draft.sections.flatMap((section) =>
            section.bars.map((bar) => ({ section_type: section.type, text: bar.text })),
          ),
          median_syllables: facts.syllables_per_bar,
        },
        top.map(({ beat }) => ({
          id: beat.id,
          title: beat.title,
          bpm: beat.bpm,
          key: beat.key,
          energy_mean: beat.energy_mean,
          moods: beat.moods,
          genres: beat.genres,
          custom_tags: beat.custom_tags,
        })),
      );
      const byId = new Map(top.map((entry) => [entry.beat.id, entry]));
      return {
        items: ranking.flatMap((item) => {
          const entry = byId.get(item.beat_id);
          return entry === undefined
            ? []
            : [
                {
                  beat: toBeatDto(entry.beat),
                  rule_score: entry.score,
                  ai_score: item.score,
                  reason: item.reason,
                },
              ];
        }),
      };
    },
  };
}
