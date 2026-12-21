import {
  IDEA_PREVIEW_MAX,
  IDEAS_PER_USER_MAX,
  idea as ideaContract,
  ideaPage,
  objectId,
  type Idea,
  type IdeaListQuery,
  type IdeaPage,
  type IdeaSongStarted,
  type IdeaSource,
  type IdeaPreview,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { songsModule } from "../songs/index.js";
import { titleFromIdea } from "./idea-title.js";
import type { IdeaCursor, IdeaRecord, IdeasRepository } from "./ideas.repository.js";

export interface NewIdeaInput {
  text: string;
  links: string[];
  source: IdeaSource;
}

const NOT_FOUND = "That idea isn't in your inbox. It may have been deleted.";

function ideaDto(record: IdeaRecord): Idea {
  return ideaContract.parse({ ...record, created_at: record.created_at.toISOString() });
}

function previewDto(record: IdeaRecord): IdeaPreview {
  return {
    id: record.id,
    text: Array.from(record.text).slice(0, IDEA_PREVIEW_MAX).join(""),
    source: record.source,
    created_at: record.created_at.toISOString(),
  };
}

function encodeCursor(record: IdeaRecord): string {
  const payload: { at: string; id: string } = {
    at: record.created_at.toISOString(),
    id: record.id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function badCursor(): ValidationError {
  return new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
}

function decodeCursor(cursor: string | undefined): IdeaCursor | null {
  if (cursor === undefined) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (typeof value === "object" && value !== null && "at" in value && "id" in value) {
      const { at, id } = value;
      const date = typeof at === "string" ? new Date(at) : null;
      if (date !== null && !Number.isNaN(date.getTime()) && objectId.safeParse(id).success) {
        return { at: date, id: String(id) };
      }
    }
  } catch {
    // An unreadable cursor is the same as a forged one.
  }
  throw badCursor();
}

export function createIdeasService(core: CoreServices, repo: IdeasRepository) {
  const songs = songsModule(core);

  async function createIdea(userId: string, input: NewIdeaInput): Promise<Idea> {
    if ((await repo.count(userId)) >= IDEAS_PER_USER_MAX) {
      throw new ConflictError(
        "idea_limit_reached",
        `You can keep up to ${String(IDEAS_PER_USER_MAX)} ideas. Delete one, then save again.`,
      );
    }
    return ideaDto(await repo.insert(userId, { ...input, created_at: core.clock.now() }));
  }

  async function requireIdea(userId: string, ideaId: string): Promise<IdeaRecord> {
    const found = await repo.find(userId, ideaId);
    if (found === null) {
      throw new NotFoundError(NOT_FOUND);
    }
    return found;
  }

  async function livingSongId(userId: string, record: IdeaRecord): Promise<string | null> {
    if (record.song_id === null) return null;
    const live = await songs.getSongTitles(userId, [record.song_id]);
    return live.has(record.song_id) ? record.song_id : null;
  }

  const alreadyUsed = (songId: string) =>
    new ConflictError(
      "idea_already_used",
      "That idea already became a song. Open the song instead.",
      { extensions: { song_id: songId } },
    );

  return {
    createIdea,

    async list(userId: string, query: IdeaListQuery): Promise<IdeaPage> {
      const rows = await repo.list(userId, query.limit + 1, decodeCursor(query.cursor));
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return ideaPage.parse({
        items: items.map(ideaDto),
        next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last) : null,
        total: await repo.count(userId),
      });
    },

    async listRecent(userId: string, options: { limit: number }): Promise<IdeaPreview[]> {
      return (await repo.list(userId, options.limit, null)).map(previewDto);
    },

    countForUser: (userId: string) => repo.count(userId),

    async remove(userId: string, ideaId: string): Promise<void> {
      if (!(await repo.remove(userId, ideaId))) {
        throw new NotFoundError(NOT_FOUND);
      }
    },

    async startSong(userId: string, ideaId: string): Promise<IdeaSongStarted> {
      const record = await requireIdea(userId, ideaId);
      const living = await livingSongId(userId, record);
      if (living !== null) {
        throw alreadyUsed(living);
      }
      const song = await songs.songs.create(userId, {
        title: titleFromIdea(record.text),
        brief: { notes: record.text },
      });
      const claimed = await repo.claimSong(
        userId,
        ideaId,
        record.song_id,
        song.id,
        core.clock.now(),
      );
      if (!claimed) {
        await songs.songs.remove(userId, song.id);
        const winner = await livingSongId(userId, await requireIdea(userId, ideaId));
        if (winner === null) {
          throw new ConflictError("idea_already_used", "That idea changed. Try again.");
        }
        throw alreadyUsed(winner);
      }
      return { song_id: song.id };
    },

    deleteAllForUser: (userId: string) => repo.deleteAllForUser(userId),
  };
}

export type IdeasService = ReturnType<typeof createIdeasService>;
