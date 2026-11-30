import { fileUrl } from "@/shared/api/files";
import { getAudioContext } from "./audio-context";

// Decodes a stored audio file (a lossless sync copy for anything timed) on the shared context.
export async function decodeFile(fileId: string, signal?: AbortSignal): Promise<AudioBuffer> {
  const response = await fetch(fileUrl(fileId), {
    credentials: "include",
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) {
    throw new Error(`The audio file answered ${String(response.status)}.`);
  }
  return getAudioContext().decodeAudioData(await response.arrayBuffer());
}
