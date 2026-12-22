import { useEffect, useEffectEvent } from "react";
import { useStudioSession } from "./studio-session";

// Runs `run` when the Next button is on `row` while this page is open (app-ui.md → Next action).
export function useStepAction(row: string, run: () => void): void {
  const { setStepAction } = useStudioSession();
  const onStep = useEffectEvent(run);
  useEffect(() => {
    setStepAction((asked) => {
      if (asked !== row) return false;
      onStep();
      return true;
    });
    return () => {
      setStepAction(null);
    };
  }, [setStepAction, row]);
}
