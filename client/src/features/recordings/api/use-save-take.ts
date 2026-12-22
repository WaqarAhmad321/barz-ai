import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TakeMetadata } from "@barz/shared";
import { encodeWav24 } from "@/shared/audio/wav";
import { removeTake } from "../lib/take-store";
import { createTake, recordingKeys } from "./recordings-api";

export interface SaveTakeInput {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly metadata: TakeMetadata;
  readonly key: string;
  readonly onProgress: (fraction: number) => void;
}

// Encoding a long take holds the main thread, so the pressed button is painted as saving first.
function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(resolve);
    });
  });
}

// Encodes the take as 24-bit WAV and uploads it with its key; the crash copy goes once saved.
export function useSaveTake(songId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveTakeInput) => {
      await afterNextPaint();
      const wav = encodeWav24(input.samples, input.sampleRate);
      const created = await createTake(
        songId,
        new Blob([wav], { type: "audio/wav" }),
        "take.wav",
        input.metadata,
        input.key,
        input.onProgress,
      );
      try {
        await removeTake(input.key);
      } catch {
        // A crash copy that can't be removed is purged later with the old ones.
      }
      return created;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recordingKeys.list(songId) }),
  });
}
