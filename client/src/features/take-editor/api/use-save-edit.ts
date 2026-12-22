import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Take } from "@barz/shared";
import { encodeWav24 } from "@/shared/audio/wav";
import { bouncePlan, bounceWindow } from "../lib/bounce-plan";
import type { Edit } from "../lib/edit-model";
import { savePlan, startsAnywhere } from "../lib/save-metadata";
import { EDIT_SAMPLE_RATE, renderBounce } from "../lib/schedule";
import { patchEditedTake, takeEditorKeys, uploadEditedTake } from "./take-editor-api";

const SAMPLES_PER_MS = EDIT_SAMPLE_RATE / 1000;

export interface SaveEditInput {
  readonly edit: Edit;
  readonly key: string;
}

// Renders the edit to a 24-bit WAV and uploads it as a new take that starts where the original
// does. The original take is never touched.
export function useSaveEdit(songId: string, original: Take, audio: AudioBuffer) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState("");
  const save = useMutation({
    mutationFn: async ({ edit, key }: SaveEditInput) => {
      setStep("Rendering the edit");
      const earliest = startsAnywhere(original) ? edit.take.start : 0;
      const window = bounceWindow(edit, earliest, SAMPLES_PER_MS);
      const samples = await renderBounce(audio, bouncePlan(edit), window);
      const plan = savePlan(original, window.start / SAMPLES_PER_MS);
      const created = await uploadEditedTake(
        songId,
        encodeWav24(samples, EDIT_SAMPLE_RATE),
        plan.metadata,
        key,
        (fraction) => {
          setStep(`Uploading ${String(Math.round(fraction * 100))}%`);
        },
      );
      return plan.nudge_ms === 0
        ? created
        : patchEditedTake(created.id, { nudge_ms: plan.nudge_ms });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: takeEditorKeys.songTakes(songId) }),
  });
  return { save, step };
}
