import type { RequestHandler, Response } from "express";
import {
  API_BASE_PATH,
  acceptRequest,
  chatRetryRequest,
  chatSendRequest,
  paginationQuery,
  rejectRequest,
  rhymeRequest,
  songParams,
  suggestionListQuery,
  suggestionParams,
  toolRunRequest,
  WRITER_TOOLS,
} from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { requestIdOf } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import type { StreamSink } from "./chat.service.js";
import type { AiModule } from "./index.js";
import type { WriterSink } from "./writer/loop.js";

type StreamRun = (
  sink: StreamSink & WriterSink,
  requestId: string,
  closed: AbortSignal,
) => Promise<void>;

// Opens the event stream only after every check passed, so earlier errors stay plain problems.
async function streamReply(res: Response, requestId: string, run: StreamRun): Promise<void> {
  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  let id = 0;
  const closed = new AbortController();
  res.on("close", () => {
    closed.abort();
  });
  const sink: StreamSink & WriterSink = {
    send(event: string, data: unknown) {
      if (!res.writableEnded) {
        res.write(`event: ${event}\nid: ${String(id)}\ndata: ${JSON.stringify(data)}\n\n`);
        id += 1;
      }
    },
    comment(text) {
      if (!res.writableEnded) {
        res.write(`: ${text}\n\n`);
      }
    },
  };
  try {
    await run(sink, requestId, closed.signal);
  } finally {
    res.end();
  }
}

export function createAiController(module: AiModule) {
  const songIdOf = (params: unknown) => parseParamsOrNotFound(songParams, params).song_id;

  const sendMessage: RequestHandler = async (req, res) => {
    const run = await module.chat.send(
      getRequestUser(req).id,
      songIdOf(req.params),
      chatSendRequest.parse(req.body),
    );
    await streamReply(res, requestIdOf(req), run);
  };

  const retryReply: RequestHandler = async (req, res) => {
    const run = await module.chat.retry(
      getRequestUser(req).id,
      songIdOf(req.params),
      chatRetryRequest.parse(req.body),
    );
    await streamReply(res, requestIdOf(req), run);
  };

  const listMessages: RequestHandler = async (req, res) => {
    res.json(
      await module.chat.list(
        getRequestUser(req).id,
        songIdOf(req.params),
        paginationQuery.parse(req.query),
      ),
    );
  };

  const clearChat: RequestHandler = async (req, res) => {
    await module.chat.clear(getRequestUser(req).id, songIdOf(req.params));
    res.status(204).end();
  };

  const stopReply: RequestHandler = async (req, res) => {
    await module.chat.stop(getRequestUser(req).id, songIdOf(req.params));
    res.status(204).end();
  };

  const runTool: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    const request = toolRunRequest.parse(req.body);
    if (
      WRITER_TOOLS.has(request.tool) &&
      req.accepts(["json", "text/event-stream"]) === "text/event-stream"
    ) {
      const run = await module.suggestions.prepareWriterLoop(
        getRequestUser(req).id,
        songId,
        request,
      );
      await streamReply(res, requestIdOf(req), run);
      return;
    }
    const suggestion = await module.suggestions.runTool(getRequestUser(req).id, songId, request);
    res
      .status(201)
      .location(`${API_BASE_PATH}/songs/${songId}/suggestions/${suggestion.id}`)
      .json(suggestion);
  };

  const listSuggestions: RequestHandler = async (req, res) => {
    res.json(
      await module.suggestions.list(
        getRequestUser(req).id,
        songIdOf(req.params),
        suggestionListQuery.parse(req.query),
      ),
    );
  };

  const getSuggestion: RequestHandler = async (req, res) => {
    const { song_id, suggestion_id } = parseParamsOrNotFound(suggestionParams, req.params);
    res.json(await module.suggestions.get(getRequestUser(req).id, song_id, suggestion_id));
  };

  const acceptSuggestion: RequestHandler = async (req, res) => {
    const { song_id, suggestion_id } = parseParamsOrNotFound(suggestionParams, req.params);
    res.json(
      await module.suggestions.accept(
        getRequestUser(req).id,
        song_id,
        suggestion_id,
        acceptRequest.parse(req.body),
      ),
    );
  };

  const rejectSuggestion: RequestHandler = async (req, res) => {
    const { song_id, suggestion_id } = parseParamsOrNotFound(suggestionParams, req.params);
    res.json(
      await module.suggestions.reject(
        getRequestUser(req).id,
        song_id,
        suggestion_id,
        rejectRequest.parse(req.body ?? {}),
      ),
    );
  };

  const findRhymes: RequestHandler = async (req, res) => {
    res.json(await module.rhymes.find(getRequestUser(req).id, rhymeRequest.parse(req.body)));
  };

  const usage: RequestHandler = async (req, res) => {
    res.json(await module.usage(getRequestUser(req).id));
  };

  return {
    sendMessage,
    retryReply,
    listMessages,
    clearChat,
    stopReply,
    runTool,
    listSuggestions,
    getSuggestion,
    acceptSuggestion,
    rejectSuggestion,
    findRhymes,
    usage,
  };
}
