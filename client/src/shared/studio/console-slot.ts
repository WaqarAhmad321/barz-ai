import { createContext, use } from "react";

// Where the Mix step's console sits in the shell: above the timeline dock, under the page. The
// console marks itself shown while it is there, so the dock compacts beside it.
export interface ConsoleSlot {
  readonly mount: HTMLElement | null;
  readonly shown: boolean;
  readonly setShown: (shown: boolean) => void;
}

export const ConsoleSlotContext = createContext<ConsoleSlot>({
  mount: null,
  shown: false,
  setShown: () => undefined,
});

export function useConsoleSlot(): ConsoleSlot {
  return use(ConsoleSlotContext);
}
