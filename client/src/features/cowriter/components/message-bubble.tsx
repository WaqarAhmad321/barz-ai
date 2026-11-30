import { Copy, RotateCcw } from "lucide-react";
import type { ChatMessage } from "@barz/shared";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { notifySuccess } from "@/shared/ui/notify";
import { canRetry, replyErrorText } from "../lib/copy";
import { SuggestionCard } from "./suggestion-card";

// Text is shown as text: paragraphs and line breaks, never as HTML.
export function ReplyText({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap break-words type-body text-ink">{text}</p>;
}

export function MessageBubble({
  message,
  latest,
  resetsAt,
  onRetry,
  onOpenSuggestion,
}: {
  message: ChatMessage;
  latest: boolean;
  resetsAt: string | null;
  onRetry: (messageId: string) => void;
  onOpenSuggestion: (id: string) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[92%] rounded-md bg-raised px-3 py-2">
        <ReplyText text={message.text} />
      </div>
    );
  }
  const ended = message.status === "stopped" || message.status === "interrupted";
  return (
    <div className="grid max-w-[92%] gap-2 rounded-md border border-line bg-surface px-3 py-2">
      {message.text !== "" && <ReplyText text={message.text} />}
      {message.suggestion_ids.map((id) => (
        <SuggestionCard key={id} suggestionId={id} onOpen={onOpenSuggestion} />
      ))}
      {message.error_code !== null && (
        <p className="type-body text-danger">{replyErrorText(message.error_code, resetsAt)}</p>
      )}
      {ended && <p className="type-label text-ink-soft">Stopped</p>}
      <div className="flex gap-1">
        {message.text !== "" && (
          <Button
            variant="ghost"
            size="icon-dense"
            aria-label="Copy reply"
            onClick={() => {
              void navigator.clipboard.writeText(message.text).then(
                () => {
                  notifySuccess("Copied");
                },
                () => undefined,
              );
            }}
          >
            <Copy aria-hidden />
          </Button>
        )}
        {latest && canRetry(message) && (
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              onRetry(message.id);
            }}
          >
            <RotateCcw aria-hidden />
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

export function LiveBubble({ text, drafting }: { text: string; drafting: boolean }) {
  return (
    <div
      className={cn("grid max-w-[92%] gap-1 rounded-md border border-line bg-surface px-3 py-2")}
    >
      {text === "" && !drafting ? (
        <p className="type-body text-ink-soft">Thinking…</p>
      ) : (
        <ReplyText text={text} />
      )}
      {drafting && <p className="type-label text-ink-soft">Drafting a suggestion…</p>}
    </div>
  );
}
