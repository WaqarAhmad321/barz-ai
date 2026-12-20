import {
  IDEA_LINKS_MAX,
  IDEA_TEXT_MAX,
  IDEAS_PER_USER_MAX,
  ideaLink,
  ideaText,
  type PocketIntent,
  type PocketIntentName,
} from "@barz/shared";
import { AppError } from "../../core/http/errors.js";
import type { IdeasModule } from "../ideas/index.js";
import type { SongsModule } from "../songs/index.js";
import { parseKeywordCommand } from "./keywords.js";
import { REPLIES, type AppLinks } from "./replies.js";

const LIST_SIZE = 8;
const HTTPS_LINK = /https:\/\/[^\s<>"]+/g;
// Characters the idea contract refuses: controls other than line feed and tab, direction
// overrides and isolates, invisible spacers. WhatsApp clients sometimes add them.
const REFUSED_CHARACTERS = /(?![\n\t])\p{Cc}|[\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]/gu;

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

// The keyword parser alone for now; the AI parser (FR-WA-10) plugs in here and falls back to it.
export function resolveIntent(_ctx: PocketContext, text: string): Promise<PocketIntent> {
  return Promise.resolve(parseKeywordCommand(text));
}

function ideaInput(raw: string): { text: string; links: string[] } | null {
  const cleaned = raw.normalize("NFC").replace(REFUSED_CHARACTERS, "");
  const parsed = ideaText.safeParse(Array.from(cleaned).slice(0, IDEA_TEXT_MAX).join(""));
  if (!parsed.success) return null;
  const links = [...new Set(parsed.data.match(HTTPS_LINK) ?? [])]
    .filter((link) => ideaLink.safeParse(link).success)
    .slice(0, IDEA_LINKS_MAX);
  return { text: parsed.data, links };
}

interface PocketDeps {
  ideas: IdeasModule;
  songs: SongsModule;
  links: AppLinks;
}

export function createPocketHandlers({ ideas, songs, links }: PocketDeps) {
  const other = () => Promise.resolve(REPLIES.unknown);

  const handlers: IntentHandlers = {
    async save_idea(ctx, intent) {
      const input = ideaInput(intent.text);
      if (input === null) return REPLIES.ideaUnreadable;
      try {
        await ideas.createIdea(ctx.userId, { ...input, source: "whatsapp" });
      } catch (error) {
        if (error instanceof AppError && error.code === "idea_limit_reached") {
          return REPLIES.ideaLimit(IDEAS_PER_USER_MAX, links);
        }
        throw error;
      }
      return REPLIES.ideaSaved(await ideas.countForUser(ctx.userId), links);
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

    // Not built yet: songs from WhatsApp (FR-WA-13, FR-WA-14) and beat links (FR-WA-17) answer
    // like an unknown message until their slices replace these entries.
    new_song: other,
    add_to_song: other,
    beat_link: other,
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

  return { run };
}
