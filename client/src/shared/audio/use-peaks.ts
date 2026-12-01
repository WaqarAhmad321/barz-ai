import { useQuery } from "@tanstack/react-query";
import { request } from "@/shared/api/request";
import { peaksDocument } from "@/shared/audio/peaks";
import type { WaveformState } from "@/shared/audio/peaks-waveform";

// A peaks file as a waveform state the shared waveform draws.
export function usePeaks(fileId: string | null): WaveformState {
  const peaks = useQuery({
    queryKey: ["takes", "peaks", fileId ?? ""],
    queryFn: ({ signal }) =>
      request(peaksDocument, {
        method: "GET",
        url: `/files/${encodeURIComponent(fileId ?? "")}`,
        signal,
      }),
    enabled: fileId !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (peaks.data !== undefined) {
    return { kind: "ready", peaks: peaks.data };
  }
  if (peaks.isError) {
    return { kind: "error", onRetry: () => void peaks.refetch() };
  }
  return fileId === null ? { kind: "processing", label: "Processing" } : { kind: "loading" };
}
