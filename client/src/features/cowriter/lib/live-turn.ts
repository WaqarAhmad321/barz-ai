import type { ChatMessage, ChatStreamEvent, Suggestion } from "@barz/shared";

export interface TurnError {
  readonly code: string;
  readonly detail: string;
}

// One reply while it streams: what the artist sent, the growing text, cards and the outcome.
export interface LiveTurn {
  readonly phase: "sending" | "streaming" | "finished" | "failed";
  readonly sent_text: string;
  readonly user_message: ChatMessage | null;
  readonly assistant_id: string | null;
  readonly text: string;
  readonly drafting: boolean;
  readonly suggestions: readonly Suggestion[];
  readonly notices: readonly { code: string; detail: string }[];
  readonly assistant_message: ChatMessage | null;
  readonly error: TurnError | null;
}

export function startTurn(sentText: string): LiveTurn {
  return {
    phase: "sending",
    sent_text: sentText,
    user_message: null,
    assistant_id: null,
    text: "",
    drafting: false,
    suggestions: [],
    notices: [],
    assistant_message: null,
    error: null,
  };
}

export function applyEvent(turn: LiveTurn, event: ChatStreamEvent): LiveTurn {
  switch (event.event) {
    case "start":
      return {
        ...turn,
        phase: "streaming",
        user_message: event.data.user_message,
        assistant_id: event.data.assistant_message_id,
      };
    case "delta":
      return { ...turn, text: turn.text + event.data.text };
    case "drafting":
      return { ...turn, drafting: true };
    case "suggestion":
      return {
        ...turn,
        drafting: false,
        suggestions: [...turn.suggestions, event.data.suggestion],
      };
    case "notice":
      return { ...turn, notices: [...turn.notices, event.data] };
    case "done":
      return {
        ...turn,
        phase: "finished",
        drafting: false,
        assistant_message: event.data.assistant_message,
      };
    case "error":
      return {
        ...turn,
        phase: "failed",
        drafting: false,
        assistant_message: event.data.assistant_message,
        error: { code: event.data.code, detail: event.data.detail },
      };
  }
}

// A failure outside the stream: before it opened, or the connection dropped.
export function failTurn(turn: LiveTurn, error: TurnError): LiveTurn {
  return turn.phase === "finished" || turn.phase === "failed"
    ? turn
    : { ...turn, phase: "failed", drafting: false, error };
}

export function isRunning(turn: LiveTurn | null): boolean {
  return turn !== null && (turn.phase === "sending" || turn.phase === "streaming");
}

// Once the refetched history carries a streamed suggestion, only the history renders it.
export function pendingSuggestions<T extends Pick<Suggestion, "id">>(
  streamed: readonly T[],
  messages: readonly Pick<ChatMessage, "suggestion_ids">[],
): readonly T[] {
  const stored = new Set(messages.flatMap((message) => message.suggestion_ids));
  return streamed.filter((suggestion) => !stored.has(suggestion.id));
}
