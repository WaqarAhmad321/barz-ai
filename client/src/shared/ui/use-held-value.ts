import { startTransition, useRef, useState } from "react";

// A control shows the value under the pointer while it is held, so it follows the hand at display
// rate however long its page takes to re-render. Letting go hands back to the page's value in a
// transition, after the edits already on their way.
export function useHeldValue<Value>(value: Value) {
  const [held, setHeld] = useState<{ readonly value: Value } | null>(null);
  // Several moves can land before one render, so what was last set is kept beside the state.
  const last = useRef<{ readonly value: Value } | null>(null);
  const shown = held === null ? value : held.value;
  return {
    shown,
    // True when the value is a move from the last one set, rendered or not.
    hold: (next: Value): boolean => {
      if (Object.is(next, last.current === null ? shown : last.current.value)) return false;
      last.current = { value: next };
      setHeld(last.current);
      return true;
    },
    release: () => {
      last.current = null;
      startTransition(() => {
        setHeld(null);
      });
    },
  };
}
