import { queryOptions, useQuery } from "@tanstack/react-query";
import { decodeFile } from "@/shared/audio/decode";

// Decoded sync copies, kept for the session: timed playback never uses the AAC stream copies.
export function decodedFileQuery(fileId: string) {
  return queryOptions({
    queryKey: ["takes", "audio", fileId],
    queryFn: ({ signal }) => decodeFile(fileId, signal),
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });
}

export function useDecoded(fileId: string | null) {
  return useQuery({ ...decodedFileQuery(fileId ?? ""), enabled: fileId !== null });
}
