import type { Draft } from "@barz/shared";
import { editableDraft, setBarText, type Caret } from "../lib/editor-ops";

const UNDO_DEPTH = 200;
const COALESCE_MS = 1000;

export interface EditorState {
  readonly draft: Draft;
  readonly past: readonly Draft[];
  readonly future: readonly Draft[];
  readonly typing: { readonly bar_id: string; readonly at: number } | null;
  readonly caret: Caret | null;
  readonly conflict_bar_ids: ReadonlySet<string>;
}

export type EditorAction =
  | { readonly type: "type"; readonly bar_id: string; readonly text: string; readonly now: number }
  | { readonly type: "apply"; readonly draft: Draft; readonly caret: Caret | null }
  | { readonly type: "adopt"; readonly draft: Draft; readonly conflict_bar_ids: readonly string[] }
  | { readonly type: "undo" }
  | { readonly type: "redo" }
  | { readonly type: "caret_placed" };

export function initialEditorState(draft: Draft): EditorState {
  return {
    draft: editableDraft(draft),
    past: [],
    future: [],
    typing: null,
    caret: null,
    conflict_bar_ids: new Set(),
  };
}

function pushPast(past: readonly Draft[], draft: Draft): Draft[] {
  return [...past, draft].slice(-UNDO_DEPTH);
}

function withoutResolvedConflicts(
  draft: Draft,
  ids: ReadonlySet<string>,
  editedBar: string | null,
) {
  if (ids.size === 0) {
    return ids;
  }
  const present = new Set(draft.sections.flatMap((s) => s.bars.map((b) => b.id)));
  return new Set([...ids].filter((id) => present.has(id) && id !== editedBar));
}

// Typing in one bar within a second is one undo step; every other change is its own step.
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "type": {
      const draft = setBarText(state.draft, action.bar_id, action.text);
      if (draft === state.draft) {
        return state;
      }
      const coalesce =
        state.typing !== null &&
        state.typing.bar_id === action.bar_id &&
        action.now - state.typing.at < COALESCE_MS;
      return {
        ...state,
        draft,
        past: coalesce ? state.past : pushPast(state.past, state.draft),
        future: [],
        typing: { bar_id: action.bar_id, at: action.now },
        conflict_bar_ids: withoutResolvedConflicts(draft, state.conflict_bar_ids, action.bar_id),
      };
    }
    case "apply":
      if (action.draft === state.draft) {
        return state;
      }
      return {
        ...state,
        draft: editableDraft(action.draft),
        past: pushPast(state.past, state.draft),
        future: [],
        typing: null,
        caret: action.caret,
        conflict_bar_ids: withoutResolvedConflicts(action.draft, state.conflict_bar_ids, null),
      };
    case "adopt":
      return {
        ...state,
        draft: editableDraft(action.draft),
        past: pushPast(state.past, state.draft),
        future: [],
        typing: null,
        conflict_bar_ids: new Set([...state.conflict_bar_ids, ...action.conflict_bar_ids]),
      };
    case "undo": {
      const previous = state.past.at(-1);
      if (previous === undefined) {
        return state;
      }
      return {
        ...state,
        draft: previous,
        past: state.past.slice(0, -1),
        future: [state.draft, ...state.future],
        typing: null,
      };
    }
    case "redo": {
      const [next, ...rest] = state.future;
      if (next === undefined) {
        return state;
      }
      return {
        ...state,
        draft: next,
        past: pushPast(state.past, state.draft),
        future: rest,
        typing: null,
      };
    }
    case "caret_placed":
      return state.caret === null ? state : { ...state, caret: null };
  }
}
