import type { AiUsage, HistoryEvent } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import type { DashboardActivity } from "../dashboard/links.js";
import { createBudget } from "./budget.js";
import { createChatRepository } from "./chat.repository.js";
import { createChatService } from "./chat.service.js";
import { createClaude } from "./claude.js";
import { mixAdvice } from "./mix-advice.js";
import { parsePocketMessage } from "./pocket.js";
import { rankBeats, type RankBeatInput, type RankSongInput } from "./rank-beats.js";
import { createRhymesService } from "./rhymes.service.js";
import { createSongInputLoader } from "./song-input.js";
import { createSuggestionsRepository, type SuggestionRecord } from "./suggestions.repository.js";
import { createSuggestionsService } from "./suggestions.service.js";
import { createWriterLoop } from "./writer/loop.js";

const KEPT_STATUSES: ReadonlySet<string> = new Set(["accepted", "edited"]);

function historyEventOf(record: SuggestionRecord): HistoryEvent | null {
  const status = record.status;
  if (
    record.decided_at === null ||
    (status !== "accepted" && status !== "edited" && status !== "rejected")
  ) {
    return null;
  }
  return {
    type: "suggestion",
    id: record.id,
    at: record.decided_at.toISOString(),
    suggestion_id: record.id,
    kind: record.kind,
    status,
    original_lines:
      record.original.bars?.map((bar) => bar.text) ??
      (record.original.title === null ? [] : [record.original.title]),
    final_lines: record.final_lines,
  };
}

function activityOf(record: SuggestionRecord): DashboardActivity | null {
  const status = record.status;
  if (record.decided_at === null || (status !== "accepted" && status !== "edited")) {
    return null;
  }
  return {
    type: "suggestion",
    id: record.id,
    at: record.decided_at.toISOString(),
    suggestion_id: record.id,
    kind: record.kind,
    status,
    song_id: record.song_id,
  };
}

function build(core: CoreServices) {
  const budget = createBudget(core.db, {
    dailyUsd: core.config.ai.dailyBudgetUsd,
    monthlyUsd: core.config.ai.monthlyBudgetUsd,
  });
  const claude = createClaude(core, budget);
  const chatRepo = createChatRepository(core.db);
  const suggestionsRepo = createSuggestionsRepository(core.db);
  const loadSong = createSongInputLoader(core);

  return {
    claude,
    budget,
    chatRepo,
    chat: createChatService({
      core,
      claude,
      budget,
      chat: chatRepo,
      suggestions: suggestionsRepo,
      loadSong,
    }),
    suggestions: createSuggestionsService({
      core,
      claude,
      repo: suggestionsRepo,
      writer: createWriterLoop({
        core,
        claude,
        budget,
        judgeModel: core.config.ai.judgeModel,
        timeoutMs: core.config.ai.writerTimeoutMs,
      }),
      loadSong,
    }),
    rhymes: createRhymesService({ claude, loadSong }),

    rankBeats: (userId: string, song: RankSongInput, beats: readonly RankBeatInput[]) =>
      rankBeats(claude, userId, song, beats),

    mixAdvice: (userId: string, facts: string) => mixAdvice(claude, userId, facts),

    parsePocketMessage: (userId: string, text: string, songTitles: readonly string[]) =>
      parsePocketMessage({ claude, limits: core.limits }, userId, text, songTitles),

    async usage(userId: string): Promise<AiUsage> {
      const state = await budget.state(userId, core.clock.now());
      return { available: claude.available, provider: claude.provider, ...state };
    },

    // Songs merges decided suggestions into the song's creative history.
    async listSuggestionsForSong(
      userId: string,
      songId: string,
      page: { before: { at: Date; id: string } | null; limit: number },
    ) {
      const records = await suggestionsRepo.decidedPage(userId, songId, page.before, page.limit);
      return records.flatMap((record) => historyEventOf(record) ?? []);
    },

    async countKeptSuggestions(userId: string): Promise<number> {
      return suggestionsRepo.countKept(userId);
    },

    async recentKeptSuggestions(userId: string, limit: number): Promise<DashboardActivity[]> {
      const records = await suggestionsRepo.recentKept(userId, limit);
      return records
        .filter((record) => KEPT_STATUSES.has(record.status))
        .flatMap((record) => activityOf(record) ?? []);
    },

    async deleteAllForSong(userId: string, songId: string): Promise<void> {
      await chatRepo.clear(userId, songId);
      await suggestionsRepo.deleteForSong(userId, songId);
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await chatRepo.deleteAllForUser(userId);
      await suggestionsRepo.deleteAllForUser(userId);
      await budget.deleteAllForUser(userId);
    },
  };
}

export type AiModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, AiModule>();

// One instance per app, shared by the ai router and the modules that call ai's services.
export function aiModule(core: CoreServices): AiModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
