import type { Edit } from "./edit-model";

export interface EditHistory {
  readonly past: readonly Edit[];
  readonly present: Edit;
  readonly future: readonly Edit[];
}

const HISTORY_LIMIT = 200;

export function startHistory(edit: Edit): EditHistory {
  return { past: [], present: edit, future: [] };
}

export function commit(history: EditHistory, edit: Edit): EditHistory {
  return edit === history.present
    ? history
    : {
        past: [...history.past, history.present].slice(-HISTORY_LIMIT),
        present: edit,
        future: [],
      };
}

export function undo(history: EditHistory): EditHistory {
  const previous = history.past.at(-1);
  return previous === undefined
    ? history
    : {
        past: history.past.slice(0, -1),
        present: previous,
        future: [history.present, ...history.future],
      };
}

export function redo(history: EditHistory): EditHistory {
  const [next, ...rest] = history.future;
  return next === undefined
    ? history
    : { past: [...history.past, history.present], present: next, future: rest };
}
