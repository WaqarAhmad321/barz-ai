import { useQuery } from "@tanstack/react-query";
import { useStudio } from "@/shared/studio/studio-context";
import { beatQuery } from "./studio-api";

// The song's linked beat: the link from the song, and the beat's files once loaded.
export function useStudioBeat() {
  const { song } = useStudio();
  const beatId = song.beat?.id ?? null;
  const beat = useQuery({ ...beatQuery(beatId ?? ""), enabled: beatId !== null });
  return { link: song.beat, beat: beat.data ?? null };
}
