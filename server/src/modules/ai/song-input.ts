import type { Draft, SongDetail } from "@barz/shared";
import type { Engine, LyricsAnalysis } from "@barz/shared/engine";
import type { CoreServices } from "../../app.js";
import { createProfileService } from "../profile/profile.service.js";
import { songsModule } from "../songs/index.js";
import { lyricEngine } from "../../core/text/lyric-engine.js";

export interface SongInput {
  readonly song: SongDetail;
  readonly draft: Draft;
  readonly revision: number;
  readonly engine: Engine;
  readonly analysis: LyricsAnalysis;
  readonly artist: { name: string | null; languages: string[]; genres: string[] };
}

// Everything a prompt reads about a song, loaded through the owning modules' services.
export function createSongInputLoader(core: CoreServices) {
  const songs = songsModule(core);
  const profiles = createProfileService(core);
  return async function load(userId: string, songId: string): Promise<SongInput> {
    const song = await songs.songs.get(userId, songId);
    const [draftState, profile, engine] = await Promise.all([
      songs.getDraft(userId, songId),
      profiles.getProfile(userId),
      lyricEngine(),
    ]);
    const analysis = engine.analyzeLyrics(draftState.draft, { bpm: song.beat?.bpm ?? null });
    return {
      song,
      draft: draftState.draft,
      revision: draftState.revision ?? song.revision,
      engine,
      analysis,
      artist: {
        name: profile.artist_name,
        languages: [...profile.languages, ...profile.custom_languages],
        genres: [...profile.genres, ...profile.custom_genres],
      },
    };
  };
}
