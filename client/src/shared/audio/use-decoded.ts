import { useQuery } from "@tanstack/react-query";
import { decodeFile } from "@/shared/audio/decode";

// Decoded sync copies, kept for the session: timed playback never uses the AAC stream copies.
export function useDecoded(fileId: string | null) {
  return useQuery({
    queryKey: ["takes", "audio", fileId ?? ""],
    queryFn: ({ signal }) => decodeFile(fileId ?? "", signal),
    enabled: fileId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });
}
