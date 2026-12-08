import type { SuggestionKind, SuggestionStatus } from "@barz/shared";

const KIND_LABELS: Record<SuggestionKind, string> = {
  rewrite: "Rewrite",
  punchline: "Punchline",
  metaphor: "Double meaning",
  continue: "Next bars",
  hook: "Hook",
  chorus: "Chorus",
  bridge: "Bridge",
  verse: "Verse",
  titles: "Title",
  concept: "Concept",
  structure: "Structure",
  feedback: "Feedback",
  flow_feedback: "Flow notes",
  chat: "Chat",
};

const STATUS_LABELS: Record<SuggestionStatus, string> = {
  pending: "Waiting for you",
  accepted: "Accepted",
  edited: "Accepted with edits",
  rejected: "Rejected",
  info: "Notes",
};

export function kindLabel(kind: SuggestionKind): string {
  return KIND_LABELS[kind];
}

export function statusLabel(status: SuggestionStatus): string {
  return STATUS_LABELS[status];
}
