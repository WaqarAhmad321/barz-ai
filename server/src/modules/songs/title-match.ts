const MARKS = /\p{M}+/gu;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;
const REPEATED_LETTER = /(\p{L})\1+/gu;

// Case, accents, punctuation and spacing never decide a match.
export function normaliseTitle(text: string): string {
  return text.normalize("NFKD").replace(MARKS, "").toLowerCase().replace(NOT_WORD, " ").trim();
}

// Roman Urdu has no fixed spelling ("raat" and "rat", "dill" and "dil"), so doubled letters
// count once.
function squeeze(token: string): string {
  return token.replace(REPEATED_LETTER, "$1");
}

function tokensOf(text: string): string[] {
  const normalised = normaliseTitle(text);
  return normalised === "" ? [] : normalised.split(" ").map(squeeze);
}

export interface TitledSong {
  readonly title: string;
  readonly activity_at: Date;
}

export type TitleMatch = "exact" | "tokens" | null;

// Every query token starts a title token, in any order.
export function matchTitle(title: string, query: string): TitleMatch {
  const wanted = tokensOf(query);
  if (wanted.length === 0) return null;
  const have = tokensOf(title);
  if (have.join(" ") === wanted.join(" ")) return "exact";
  return wanted.every((token) => have.some((candidate) => candidate.startsWith(token)))
    ? "tokens"
    : null;
}

// Exact matches first, then token matches, newest activity first within each.
export function rankByTitle<Song extends TitledSong>(
  songs: readonly Song[],
  query: string,
  limit: number,
): { song: Song; match: Exclude<TitleMatch, null> }[] {
  return songs
    .flatMap((song) => {
      const match = matchTitle(song.title, query);
      return match === null ? [] : [{ song, match }];
    })
    .sort((a, b) => {
      if (a.match !== b.match) return a.match === "exact" ? -1 : 1;
      return b.song.activity_at.getTime() - a.song.activity_at.getTime();
    })
    .slice(0, limit);
}
