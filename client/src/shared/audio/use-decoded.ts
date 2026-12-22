import { queryOptions, useQuery } from "@tanstack/react-query";
import { decodeFile } from "@/shared/audio/decode";

// Outlives a stretch of writing, so coming back to Record or Mix plays at once.
const DECODED_KEPT_MS = 30 * 60 * 1000;

// Decoded sync copies, kept for the session: timed playback never uses the AAC stream copies.
export function decodedFileQuery(fileId: string) {
  return queryOptions({
    queryKey: ["takes", "audio", fileId],
    queryFn: ({ signal }) => decodeFile(fileId, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: DECODED_KEPT_MS,
    structuralSharing: false,
  });
}

export function useDecoded(fileId: string | null) {
  return useQuery({ ...decodedFileQuery(fileId ?? ""), enabled: fileId !== null });
}
