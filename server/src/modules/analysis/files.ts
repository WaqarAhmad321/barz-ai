import type { CoreServices } from "../../app.js";
import { PermanentJobError } from "../../core/jobs/errors.js";
import type { OutputFile } from "./audio-contracts.js";

export async function storageKeyOf(
  core: CoreServices,
  userId: string,
  fileId: string,
): Promise<string> {
  const file = await core.files.getFileForOwner(userId, fileId);
  if (file === null) {
    throw new PermanentJobError("input_not_found", "The audio file for this job is gone.");
  }
  return file.storage_key;
}

// A file the audio service wrote, registered under its owner once it is known to exist.
export async function recordOutput(
  core: CoreServices,
  userId: string,
  kind: "beat" | "take" | "analysis",
  output: OutputFile,
  durationMs: number | null,
): Promise<string> {
  const file = await core.files.createFileRecord(userId, {
    kind,
    storage_key: output.key,
    mime: output.mime,
    ext: output.ext,
    bytes: output.bytes,
    sha256: output.sha256,
    duration_ms: durationMs,
  });
  return file.id;
}

export async function deleteFiles(
  core: CoreServices,
  userId: string,
  fileIds: readonly string[],
): Promise<void> {
  for (const fileId of fileIds) {
    await core.files.deleteFileForOwner(userId, fileId);
  }
}
