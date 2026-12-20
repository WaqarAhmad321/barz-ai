import {
  IDEA_LINKS_MAX,
  IDEA_TEXT_MAX,
  IDEAS_PER_USER_MAX,
  ideaLink,
  ideaText,
  POCKET_CHOICE_TTL_MS,
  POCKET_SONG_MATCHES_MAX,
  POCKET_SONG_TITLES_MAX,
  pocketIntent,
  SONG_LIMIT,
  SONG_TITLE_MAX,
  songTitle,
  type PocketIntent,
  type PocketIntentName,
  type WhatsappMedia,
} from "@barz/shared";
import type { Clock } from "../../core/clock.js";
import { AppError, RateLimitedError } from "../../core/http/errors.js";
import type { AiModule } from "../ai/index.js";
import { isYoutubeUrl, YoutubeImportOffError, type ImportRequest } from "../beats/index.js";
import type { IdeasModule } from "../ideas/index.js";
import type { SongsModule } from "../songs/index.js";
import { parseChoice, pocketBars, REFUSED_CHARACTERS } from "./bars.js";
import { parseKeywordCommand } from "./keywords.js";
import { REPLIES, type AppLinks } from "./replies.js";
import type { WhatsappRepository } from "./whatsapp.repository.js";

const LIST_SIZE = 8;
const NEW_SONG_TITLE = "Naya gaana";
const WHATSAPP_SECTION_LABEL = "WhatsApp";
const HTTPS_LINK = /https:\/\/[^\s<>"]+/g;
const AUDIO_PATH = /\.(mp3|wav|m4a|flac|ogg|opus|aac|webm)$/i;
const AUDIO_MIME_PREFIX = "audio/";
// Commands this cheap never spend an AI call (FR-WA-10).
const KEYWORD_ONLY: ReadonlySet<PocketIntentName> = new Set(["help", "list_songs", "list_ideas"]);

export interface PocketContext {
  userId: string;
  phone: string;
}

type IntentOf<Name extends PocketIntentName> = Extract<PocketIntent, { intent: Name }>;
type IntentHandler<Name extends PocketIntentName> = (
  ctx: PocketContext,
  intent: IntentOf<Name>,
) => Promise<string>;
export type IntentHandlers = { [Name in PocketIntentName]: IntentHandler<Name> };

function ideaInput(raw: string): { text: string; links: string[] } | null {
  const cleaned = raw.normalize("NFC").replace(REFUSED_CHARACTERS, "");
  const parsed = ideaText.safeParse(Array.from(cleaned).slice(0, IDEA_TEXT_MAX).join(""));
  if (!parsed.success) return null;
  const links = [...new Set(parsed.data.match(HTTPS_LINK) ?? [])]
    .filter((link) => ideaLink.safeParse(link).success)
    .slice(0, IDEA_LINKS_MAX);
  return { text: parsed.data, links };
}

// A keyword title is the raw first line; the songs model refuses one over 120 characters.
function newSongTitle(raw: string | null): string {
  const cleaned = (raw ?? "").normalize("NFC").replace(REFUSED_CHARACTERS, "").trim();
  const parsed = songTitle.safeParse(Array.from(cleaned).slice(0, SONG_TITLE_MAX).join(""));
  return parsed.success ? parsed.data : NEW_SONG_TITLE;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof AppError && error.code === code;
}

export interface BeatImportPort {
  youtubeEnabled: boolean;
  enqueueImport(userId: string, request: ImportRequest): Promise<unknown>;
}

// A direct audio link: https and a path ending in an audio extension (FR-WA-17).
export function isDirectAudioLink(link: string): boolean {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return url.protocol === "https:" && AUDIO_PATH.test(url.pathname);
}

interface PocketDeps {
  beats: BeatImportPort;
  ideas: IdeasModule;
  songs: SongsModule;
  ai: AiModule;
  repo: WhatsappRepository;
  clock: Clock;
  links: AppLinks;
}

interface CleanBars {
  bars: string[];
  cut: boolean;
}

export function createPocketHandlers({ beats, ideas, songs, ai, repo, clock, links }: PocketDeps) {
  const other = () => Promise.resolve(REPLIES.unknown);

  // Null once saved, else the reply that says why not.
  async function saveIdea(ctx: PocketContext, raw: string): Promise<string | null> {
    const input = ideaInput(raw);
    if (input === null) return REPLIES.ideaUnreadable;
    try {
      await ideas.createIdea(ctx.userId, { ...input, source: "whatsapp" });
    } catch (error) {
      if (hasCode(error, "idea_limit_reached")) {
        return REPLIES.ideaLimit(IDEAS_PER_USER_MAX, links);
      }
      throw error;
    }
    return null;
  }

  async function startImport(ctx: PocketContext, request: ImportRequest): Promise<string> {
    try {
      await beats.enqueueImport(ctx.userId, { ...request, notify: "whatsapp" });
    } catch (error) {
      if (error instanceof YoutubeImportOffError) return REPLIES.youtubeOff;
      if (error instanceof RateLimitedError || hasCode(error, "job_limit_reached")) {
        return REPLIES.importLimit;
      }
      throw error;
    }
    return REPLIES.beatStarted;
  }

  // An audio file (not a voice note) sent as a message or document becomes a beat; its caption,
  // if any, is the title.
  async function importAttachment(
    ctx: PocketContext,
    media: WhatsappMedia,
    caption: string | null,
  ): Promise<string> {
    if (!media.mime.toLowerCase().startsWith(AUDIO_MIME_PREFIX)) return REPLIES.notAudio;
    const title = caption?.replace(REFUSED_CHARACTERS, "").trim() ?? "";
    return startImport(ctx, {
      source: "attachment",
      url: media.url,
      filename: media.filename,
      title: title === "" ? null : title,
    });
  }

  // The AI reads plain language. When it is off, over budget, paused, refuses, answers badly or
  // finds nothing, the keyword parser decides, and the reply never mentions the failure.
  async function resolveIntent(ctx: PocketContext, text: string): Promise<PocketIntent> {
    const keyword = parseKeywordCommand(text);
    if (text.trim() === "" || KEYWORD_ONLY.has(keyword.intent)) return keyword;
    const recent = await songs.listForDashboard(ctx.userId, { limit: POCKET_SONG_TITLES_MAX });
    let parsed: PocketIntent;
    try {
      parsed = await ai.parsePocketMessage(
        ctx.userId,
        text,
        recent.map((song) => song.title),
      );
    } catch (error) {
      if (error instanceof AppError) return keyword;
      throw error;
    }
    const checked = pocketIntent.safeParse(parsed);
    return !checked.success || checked.data.intent === "other" ? keyword : checked.data;
  }

  async function appendBars(ctx: PocketContext, songId: string, bars: CleanBars) {
    try {
      const appended = await songs.appendSection(
        ctx.userId,
        songId,
        { type: "verse", label: WHATSAPP_SECTION_LABEL, bars: bars.bars },
        "whatsapp",
      );
      return REPLIES.barsAdded(appended.title, appended.bar_count, bars.cut);
    } catch (error) {
      if (hasCode(error, "not_found")) return REPLIES.songGone;
      if (hasCode(error, "song_archived")) return REPLIES.songArchived;
      if (hasCode(error, "draft_limit_reached")) return REPLIES.draftFull;
      if (hasCode(error, "revision_conflict")) return REPLIES.saveConflict;
      throw error;
    }
  }

  // Any message ends a pending "which song?". Only a listed number answers it; anything else is
  // null and the caller handles the message as new. appendSection checks the owner again.
  async function answerChoice(ctx: PocketContext, text: string): Promise<string | null> {
    const choice = await repo.takeSongChoice(ctx.phone, clock.now());
    if (choice === null) return null;
    const picked = parseChoice(text, choice.song_ids.length);
    const songId = picked === null ? undefined : choice.song_ids[picked - 1];
    if (songId === undefined) return null;
    return appendBars(ctx, songId, { bars: choice.bars, cut: false });
  }

  const handlers: IntentHandlers = {
    async save_idea(ctx, intent) {
      const refused = await saveIdea(ctx, intent.text);
      return refused ?? REPLIES.ideaSaved(await ideas.countForUser(ctx.userId), links);
    },

    async new_song(ctx, intent) {
      const bars = pocketBars(intent.bars);
      try {
        const song = await songs.createSong(ctx.userId, {
          title: newSongTitle(intent.title),
          ...(bars.bars.length === 0
            ? {}
            : { section: { type: "verse", label: "", bars: bars.bars } }),
        });
        return REPLIES.songCreated(song, bars.bars.length, bars.cut, links);
      } catch (error) {
        if (hasCode(error, "song_limit_reached")) return REPLIES.songLimit(SONG_LIMIT, links);
        throw error;
      }
    },

    async add_to_song(ctx, intent) {
      const bars = pocketBars(intent.bars);
      if (bars.bars.length === 0) return REPLIES.noBars;
      const matches = await songs.findSongsByTitle(ctx.userId, intent.song_query);
      const exact = matches.filter((song) => song.exact);
      const target = matches.length === 1 ? matches[0] : exact.length === 1 ? exact[0] : undefined;
      if (target !== undefined) return appendBars(ctx, target.id, bars);
      if (matches.length === 0) {
        const recent = await songs.listForDashboard(ctx.userId, { limit: POCKET_SONG_MATCHES_MAX });
        return REPLIES.songNotFound(intent.song_query, recent, links);
      }
      const now = clock.now();
      await repo.saveSongChoice(
        ctx.phone,
        { intent: "add_to_song", bars: bars.bars, song_ids: matches.map((song) => song.id) },
        new Date(now.getTime() + POCKET_CHOICE_TTL_MS),
        now,
      );
      return REPLIES.pickSong(matches, bars.cut);
    },

    async list_songs(ctx) {
      const recent = await songs.listForDashboard(ctx.userId, { limit: LIST_SIZE + 1 });
      if (recent.length === 0) return REPLIES.noSongs(links);
      return REPLIES.songs(recent.slice(0, LIST_SIZE), recent.length > LIST_SIZE, links);
    },

    async list_ideas(ctx) {
      const recent = await ideas.listRecent(ctx.userId, { limit: LIST_SIZE + 1 });
      if (recent.length === 0) return REPLIES.noIdeas;
      return REPLIES.ideas(recent.slice(0, LIST_SIZE), recent.length > LIST_SIZE, links);
    },

    help: () => Promise.resolve(REPLIES.help),
    other,

    async beat_link(ctx, intent) {
      const url = intent.url.trim();
      if (isYoutubeUrl(url)) {
        if (!beats.youtubeEnabled) return REPLIES.youtubeOff;
        return startImport(ctx, { source: "youtube", url, title: intent.title });
      }
      if (isDirectAudioLink(url)) {
        return startImport(ctx, { source: "link", url, title: intent.title });
      }
      return (await saveIdea(ctx, url)) ?? REPLIES.beatLinkSavedAsIdea(links);
    },
  };

  // A switch keeps each intent paired with its own handler type.
  function run(ctx: PocketContext, intent: PocketIntent): Promise<string> {
    switch (intent.intent) {
      case "save_idea":
        return handlers.save_idea(ctx, intent);
      case "new_song":
        return handlers.new_song(ctx, intent);
      case "add_to_song":
        return handlers.add_to_song(ctx, intent);
      case "list_songs":
        return handlers.list_songs(ctx, intent);
      case "list_ideas":
        return handlers.list_ideas(ctx, intent);
      case "beat_link":
        return handlers.beat_link(ctx, intent);
      case "help":
        return handlers.help(ctx, intent);
      case "other":
        return handlers.other(ctx, intent);
    }
  }

  return { run, resolveIntent, answerChoice, importAttachment };
}
