import { Router, type RequestHandler } from "express";
import { methodNotAllowed } from "../../core/http/problem.js";
import { findRequestUser } from "../../core/http/session.js";
import { clientIpKey } from "../../core/rate-limit/rate-limit.middleware.js";
import { analysisModule, registerFeedbackGate } from "../analysis/index.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import { registerDashboardSource } from "../dashboard/links.js";
import type { ModuleRouterFactory } from "../index.js";
import { registerHistorySource, registerSongDataDeleter } from "../songs/index.js";
import { createAiController } from "./ai.controller.js";
import { aiModule } from "./index.js";
import { registerChatSummaryJob } from "./summary.job.js";
import { feedbackGate, registerDeliveryFeedbackJob } from "./delivery-feedback.job.js";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// Per user: chat send and retry share one pair of limits, tools another, rhymes a third.
const LIMITS = {
  chat: [
    { name: "ai_chat_minute", limit: 12, window_ms: MINUTE_MS },
    { name: "ai_chat_day", limit: 300, window_ms: DAY_MS },
  ],
  tools: [
    { name: "ai_tools_minute", limit: 20, window_ms: MINUTE_MS },
    { name: "ai_tools_day", limit: 400, window_ms: DAY_MS },
  ],
  rhymes: [
    { name: "ai_rhymes_minute", limit: 30, window_ms: MINUTE_MS },
    { name: "ai_rhymes_day", limit: 600, window_ms: DAY_MS },
  ],
} as const;

export const createAiRouter: ModuleRouterFactory = (core) => {
  const module = aiModule(core);
  const controller = createAiController(module);

  registerChatSummaryJob(core, { chat: module.chatRepo, claude: module.claude });
  registerDeliveryFeedbackJob(core, { claude: module.claude, takes: analysisModule(core).takes });
  registerFeedbackGate(core, feedbackGate(core, module.claude, module.budget));
  registerHistorySource(core, "suggestion", (userId, songId, page) =>
    module.listSuggestionsForSong(userId, songId, page),
  );
  registerSongDataDeleter(core, "ai", (userId, songId) => module.deleteAllForSong(userId, songId));
  registerUserDataDeleter(core, "ai", (userId) => module.deleteAllForUser(userId));
  registerDashboardSource(core, "suggestions", {
    count: (userId) => module.countKeptSuggestions(userId),
    recent: (userId, limit) => module.recentKeptSuggestions(userId, limit),
  });

  const limited = (group: keyof typeof LIMITS): RequestHandler[] =>
    LIMITS[group].map((policy) =>
      core.rateLimit(policy, {
        key: (req) => findRequestUser(req)?.id ?? `ip:${clientIpKey(req)}`,
      }),
    );

  const router = Router();
  router
    .route("/songs/:song_id/chat/messages")
    .get(controller.listMessages)
    .post(...limited("chat"), controller.sendMessage)
    .delete(controller.clearChat)
    .all(methodNotAllowed(["GET", "HEAD", "POST", "DELETE"]));
  router
    .route("/songs/:song_id/chat/retry")
    .post(...limited("chat"), controller.retryReply)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/chat/stop")
    .post(controller.stopReply)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/suggestions")
    .get(controller.listSuggestions)
    .post(...limited("tools"), controller.runTool)
    .all(methodNotAllowed(["GET", "HEAD", "POST"]));
  router
    .route("/songs/:song_id/suggestions/:suggestion_id")
    .get(controller.getSuggestion)
    .all(methodNotAllowed(["GET", "HEAD"]));
  router
    .route("/songs/:song_id/suggestions/:suggestion_id/accept")
    .post(controller.acceptSuggestion)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/songs/:song_id/suggestions/:suggestion_id/reject")
    .post(controller.rejectSuggestion)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/ai/rhymes")
    .post(...limited("rhymes"), controller.findRhymes)
    .all(methodNotAllowed(["POST"]));
  router
    .route("/ai/usage")
    .get(controller.usage)
    .all(methodNotAllowed(["GET", "HEAD"]));
  return router;
};
