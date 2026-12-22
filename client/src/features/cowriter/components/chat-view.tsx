import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { MessageSquareText, Send, Square, X } from "lucide-react";
import { useState } from "react";
import { CHAT_TEXT_MAX } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import type { CowriterPaneProps } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { Textarea } from "@/shared/ui/textarea";
import { messagesQuery, usageQuery } from "../api/cowriter-keys";
import { useChat } from "../api/use-chat";
import { replyErrorText } from "../lib/copy";
import { pendingSuggestions } from "../lib/live-turn";
import { barRange, startersFor } from "../lib/tools";
import { BarTools } from "./bar-tools";
import { LiveBubble, MessageBubble, ReplyText } from "./message-bubble";
import { SuggestionCardView } from "./suggestion-card";

function selectionKey(
  selection: { section_id: string; bar_ids: readonly string[] } | null,
): string {
  return selection === null ? "" : `${selection.section_id}:${selection.bar_ids.join(",")}`;
}

export function ChatView({
  toolRequest,
  onOpenSuggestion,
}: {
  toolRequest: CowriterPaneProps["tool_request"];
  onOpenSuggestion: (id: string) => void;
}) {
  const studio = useStudio();
  const songId = studio.song_id;
  const history = useInfiniteQuery(messagesQuery(songId));
  const usage = useQuery(usageQuery());
  const chat = useChat(songId);
  const [text, setText] = useState("");
  const [detached, setDetached] = useState<string | null>(null);

  const selection = studio.selection;
  const attached = selection !== null && selectionKey(selection) !== detached ? selection : null;
  const messages = (history.data?.pages.flatMap((page) => page.items) ?? []).toReversed();
  const latestAssistant = messages.findLast((message) => message.role === "assistant");
  const resetsAt = usage.data?.resets_at ?? null;
  const turn = chat.turn;
  const starters = startersFor(studio.song.brief);

  useShortcut({
    keys: "escape",
    scope: "Co-writer",
    description: "Stop the reply",
    enabled: chat.running,
    handler: () => {
      void chat.stop();
    },
  });

  function send(message: string) {
    const trimmed = message.trim();
    if (trimmed === "" || chat.running) {
      return;
    }
    void chat.send(
      trimmed,
      attached === null
        ? null
        : { section_id: attached.section_id, bar_ids: [...attached.bar_ids] },
      () => {
        setText("");
      },
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
        role="region"
        aria-label="Conversation"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe scrollable-region-focusable: keyboard users scroll the history from here.
        tabIndex={0}
      >
        {history.hasNextPage && (
          <Button
            variant="ghost"
            size="dense"
            className="self-center"
            disabled={history.isFetchingNextPage}
            onClick={() => {
              void history.fetchNextPage();
            }}
          >
            {history.isFetchingNextPage ? "Loading…" : "Load earlier messages"}
          </Button>
        )}
        {history.isPending ? (
          <LoadingBlock label="Loading the conversation" />
        ) : history.isError ? (
          <ErrorState
            title="Couldn't load the conversation"
            detail={messageForError(toApiError(history.error))}
            onRetry={() => {
              void history.refetch();
            }}
          />
        ) : messages.length === 0 && turn === null ? (
          <EmptyState
            icon={MessageSquareText}
            title="Talk it through"
            description={
              starters.length === 0
                ? "Tell me the idea, story or feeling behind this song."
                : "Start from your brief, or say anything."
            }
            action={
              starters.length === 0 ? undefined : (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {starters.map((starter) => (
                    <Button
                      key={starter}
                      variant="secondary"
                      size="dense"
                      className="h-auto min-h-8 max-w-full shrink py-1.5 whitespace-normal"
                      onClick={() => {
                        send(starter);
                      }}
                    >
                      {starter}
                    </Button>
                  ))}
                </div>
              )
            }
          />
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              latest={!chat.running && message.id === latestAssistant?.id}
              resetsAt={resetsAt}
              onRetry={(id) => {
                void chat.retry(id);
              }}
              onOpenSuggestion={onOpenSuggestion}
            />
          ))
        )}
        {turn !== null && (
          <>
            {turn.sent_text !== "" && (
              <div className="ml-auto max-w-[92%] rounded-md bg-raised px-3 py-2">
                <ReplyText text={turn.sent_text} />
              </div>
            )}
            <LiveBubble text={turn.text} drafting={turn.drafting} />
            {pendingSuggestions(turn.suggestions, messages).map((suggestion) => (
              <SuggestionCardView
                key={suggestion.id}
                suggestion={suggestion}
                onOpen={onOpenSuggestion}
              />
            ))}
          </>
        )}
        <p aria-live="polite" className="sr-only">
          {chat.announcement}
        </p>
      </div>

      <div className="grid gap-3 border-t border-line p-4">
        {usage.data?.available === false ? (
          <p className="type-body text-ink-soft">
            AI isn&apos;t set up on this server. Writing still works.
          </p>
        ) : (
          <>
            <BarTools
              key={toolRequest?.request_key ?? 0}
              initialTool={toolRequest?.tool ?? null}
              onResult={onOpenSuggestion}
            />
            {chat.failure !== null && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 type-body text-danger"
              >
                <span>{replyErrorText(chat.failure.code, resetsAt)}</span>
                <Button
                  variant="ghost"
                  size="icon-dense"
                  aria-label="Dismiss"
                  onClick={chat.clearFailure}
                >
                  <X aria-hidden />
                </Button>
              </div>
            )}
            {attached !== null && (
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-raised px-2.5 py-1 type-label text-ink">
                  About {barRange(studio.draft, attached.bar_ids)}
                </span>
                <Button
                  variant="ghost"
                  size="icon-dense"
                  aria-label="Don't send the selected bars"
                  onClick={() => {
                    setDetached(selectionKey(attached));
                  }}
                >
                  <X aria-hidden />
                </Button>
              </div>
            )}
            <form
              className="flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                send(text);
              }}
            >
              <label className="sr-only" htmlFor="cowriter-message">
                Message the co-writer
              </label>
              <Textarea
                id="cowriter-message"
                value={text}
                maxLength={CHAT_TEXT_MAX}
                rows={2}
                className="min-h-11 flex-1"
                placeholder="Ask for hooks, a rhyme, a better second bar…"
                disabled={chat.running}
                onChange={(event) => {
                  setText(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    send(text);
                  }
                }}
              />
              {chat.running ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    void chat.stop();
                  }}
                >
                  <Square aria-hidden />
                  Stop
                </Button>
              ) : (
                <Button type="submit" disabled={text.trim() === ""}>
                  <Send aria-hidden />
                  Send
                </Button>
              )}
            </form>
          </>
        )}
      </div>
    </div>
  );
}
