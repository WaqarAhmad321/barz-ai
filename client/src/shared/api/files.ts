import { clientConfig } from "@/shared/config";

// Where the browser streams a stored file from (Range requests work for audio).
export function fileUrl(fileId: string): string {
  return `${clientConfig.apiBaseUrl}/files/${encodeURIComponent(fileId)}`;
}
