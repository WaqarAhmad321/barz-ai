import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { BEAT_TITLE_MAX, UPLOAD_LIMITS, type BeatImportSource, type JobRef } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { sanitizeDownloadName, type ReceivedUpload } from "../../core/files/upload.js";
import { AppError } from "../../core/http/errors.js";
import {
  AudioBusyError,
  AudioRejectedError,
  AudioUnavailableError,
} from "../../core/integrations/audio-service.js";
import { PermanentJobError, RetryableJobError } from "../../core/jobs/errors.js";
import type { JobContext } from "../../core/jobs/queue.js";
import {
  bodyToTemp,
  DownloadFailedError,
  UnsafeUrlError,
  type DownloadedFile,
} from "../../core/net/download.js";
import type { BeatsRepository } from "./beats.repository.js";
import { titleFromFileName, type BeatsService, type ImportNotice } from "./beats.service.js";

const HOUR_MS = 60 * 60 * 1000;
// One budget for the upload form and imports (FR-BEAT-18).
export const UPLOAD_POLICY = { name: "beat_upload", limit: 30, window_ms: HOUR_MS };

const IMPORT_URL_MAX = 4096;
const IMPORT_TIMEOUT_MS = 10 * 60 * 1000;
const IMPORT_ATTEMPTS = 3;
const DOWNLOAD_TIMEOUT_MS = 120 * 1000;
const YOUTUBE_CALL_TIMEOUT_MS = 8 * 60 * 1000;
const YOUTUBE_MAX_DURATION_S = 600;
const IMPORTED_TITLE = "Imported beat";
const WHATSAPP_LICENSE_NOTE = "Imported from WhatsApp";
const YOUTUBE_HOSTS: ReadonlySet<string> = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

export const IMPORT_FAILURE_REASONS = [
  "not_audio",
  "too_large",
  "too_long",
  "duplicate_beat",
  "quota_exceeded",
  "download_failed",
  "youtube_unavailable",
  "unsupported_audio_format",
  "processing_failed",
] as const;
export type ImportFailureReason = (typeof IMPORT_FAILURE_REASONS)[number];

const IMPORT_SOURCES = ["attachment", "link", "youtube"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number] & BeatImportSource;

const importBeatPayload = z.strictObject({
  source: z.enum(IMPORT_SOURCES),
  url: z.string().min(1).max(IMPORT_URL_MAX),
  title: z.string().max(BEAT_TITLE_MAX).nullable(),
  filename: z
    .string()
    .max(BEAT_TITLE_MAX * 2)
    .nullable(),
  notify: z.enum(["whatsapp"]).nullable(),
});
type ImportBeatPayload = z.infer<typeof importBeatPayload>;

const youtubeImported = z.object({ duration_s: z.number().min(0), title: z.string().nullable() });

export interface ImportRequest {
  source: ImportSource;
  url: string;
  title?: string | null;
  filename?: string | null;
  notify?: "whatsapp" | null;
}

export interface StoredAudioFields {
  title: string;
  license_note: string;
  import_source: BeatImportSource;
}

export class YoutubeImportOffError extends Error {
  constructor() {
    super("YouTube import is switched off (BEAT_IMPORT_YOUTUBE=false).");
    this.name = "YoutubeImportOffError";
  }
}

export function isYoutubeUrl(link: string): boolean {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return url.protocol === "https:" && YOUTUBE_HOSTS.has(url.hostname.toLowerCase());
}

class ImportFailure extends Error {
  readonly reason: ImportFailureReason;
  readonly retryable: boolean;
  readonly existingTitle: string | null;

  constructor(
    reason: ImportFailureReason,
    retryable: boolean,
    options: { cause?: unknown; existingTitle?: string | null } = {},
  ) {
    super(`The beat import failed: ${reason}.`, { cause: options.cause });
    this.name = "ImportFailure";
    this.reason = reason;
    this.retryable = retryable;
    this.existingTitle = options.existingTitle ?? null;
  }
}

const UNSAFE_REASONS: Record<UnsafeUrlError["reason"], ImportFailureReason> = {
  scheme: "download_failed",
  address: "download_failed",
  origin: "download_failed",
  content_type: "not_audio",
  too_large: "too_large",
};

const AUDIO_SERVICE_REASONS: Readonly<Record<string, ImportFailureReason>> = {
  too_long: "too_long",
  not_audio: "not_audio",
};

function toImportFailure(error: unknown): ImportFailure {
  if (error instanceof ImportFailure) return error;
  if (error instanceof UnsafeUrlError)
    return new ImportFailure(UNSAFE_REASONS[error.reason], false);
  if (error instanceof DownloadFailedError) {
    return new ImportFailure("download_failed", error.retryable, { cause: error });
  }
  if (error instanceof AudioRejectedError) {
    return new ImportFailure(
      AUDIO_SERVICE_REASONS[error.serviceCode] ?? "youtube_unavailable",
      false,
    );
  }
  if (error instanceof AudioUnavailableError) {
    return new ImportFailure("youtube_unavailable", true, { cause: error });
  }
  if (error instanceof AppError) {
    if (error.code === "quota_exceeded") return new ImportFailure("quota_exceeded", false);
    if (error.code === "file_too_large") return new ImportFailure("too_large", false);
  }
  return new ImportFailure("download_failed", true, { cause: error });
}

function hostOf(link: string): string | null {
  return URL.canParse(link) ? new URL(link).hostname.toLowerCase() : null;
}

function nameFromLink(link: string): string | null {
  if (!URL.canParse(link)) return null;
  const last = new URL(link).pathname.split("/").at(-1) ?? "";
  try {
    return sanitizeDownloadName(decodeURIComponent(last));
  } catch {
    return sanitizeDownloadName(last);
  }
}

function chooseTitle(...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    const title = titleFromFileName(candidate);
    if (title !== "Untitled beat") return title;
  }
  return IMPORTED_TITLE;
}

interface ImportDeps {
  core: CoreServices;
  repo: BeatsRepository;
  beats: BeatsService;
}

export function createBeatImports({ core, repo, beats }: ImportDeps) {
  const { config, storage } = core;

  async function sniffed(downloaded: DownloadedFile, name: string | null): Promise<ReceivedUpload> {
    const detected = await fileTypeFromBuffer(downloaded.head);
    const allowed = UPLOAD_LIMITS.beat.extensions;
    if (detected === undefined || !allowed.some((ext) => ext === detected.ext)) {
      throw new ImportFailure("unsupported_audio_format", false);
    }
    return {
      kind: "beat",
      temp_path: downloaded.temp_path,
      bytes: downloaded.bytes,
      sha256: downloaded.sha256,
      mime: detected.mime,
      ext: detected.ext,
      download_name: name,
      fields: {},
    };
  }

  // The audio service writes the YouTube audio to a key; it is copied into a temp file with the
  // same cap and hashing as any download, and the key is removed either way.
  async function fromYoutube(
    payload: ImportBeatPayload,
    ctx: JobContext,
  ): Promise<{ file: DownloadedFile; title: string | null }> {
    if (!config.beats.importYoutube) {
      throw new ImportFailure("youtube_unavailable", false);
    }
    const key = storage.newKey("beat", "m4a");
    try {
      const answer = await core.audio.request(
        "/v1/import/youtube",
        { url: payload.url, output_key: key, max_duration_s: YOUTUBE_MAX_DURATION_S },
        youtubeImported,
        {
          timeoutMs: YOUTUBE_CALL_TIMEOUT_MS,
          jobId: ctx.job_id,
          ...(ctx.owner_id === null ? {} : { userId: ctx.owner_id }),
        },
      );
      const file = await bodyToTemp(
        storage,
        storage.open(key),
        config.beats.importMaxBytes,
        null,
        ctx.signal,
      );
      return { file, title: answer.title };
    } finally {
      await storage.delete(key);
    }
  }

  async function download(
    payload: ImportBeatPayload,
    ctx: JobContext,
  ): Promise<{ file: DownloadedFile; title: string | null }> {
    const limits = { max_bytes: config.beats.importMaxBytes, signal: ctx.signal };
    switch (payload.source) {
      case "attachment": {
        const origin = config.whatsapp.mediaOrigin;
        if (origin === null) throw new ImportFailure("download_failed", false);
        const file = await core.downloads.fetchMedia(payload.url, {
          ...limits,
          origin,
          api_key: config.whatsapp.wahaApiKey,
          timeout_ms: DOWNLOAD_TIMEOUT_MS,
        });
        return { file, title: null };
      }
      case "link": {
        const file = await core.downloads.safeDownload(payload.url, {
          ...limits,
          timeout_ms: DOWNLOAD_TIMEOUT_MS,
          accept: ["audio/"],
        });
        return { file, title: null };
      }
      case "youtube":
        return fromYoutube(payload, ctx);
    }
  }

  async function sendFailure(
    userId: string,
    payload: ImportBeatPayload,
    failure: ImportFailure,
  ): Promise<void> {
    if (payload.notify === null) return;
    await core.events.enqueue("beat_import_failed", userId, {
      reason: failure.reason,
      title: failure.existingTitle,
    });
  }

  async function run(payload: ImportBeatPayload, ctx: JobContext): Promise<{ beat_id: string }> {
    const userId = ctx.owner_id;
    if (userId === null)
      throw new PermanentJobError("payload_invalid", "No artist for this import.");
    const { file, title: sourceTitle } = await download(payload, ctx);
    const name =
      payload.source === "link"
        ? nameFromLink(payload.url)
        : sanitizeDownloadName(payload.filename ?? undefined);
    let received: ReceivedUpload;
    try {
      received = await sniffed(file, name);
    } catch (error) {
      await storage.deleteTemp(file.temp_path);
      throw error;
    }
    const host = payload.source === "attachment" ? null : hostOf(payload.url);
    try {
      const stored = await beats.storeReceived(userId, received, {
        title: chooseTitle(payload.title, sourceTitle, name),
        license_note: host === null ? WHATSAPP_LICENSE_NOTE : `Imported from ${host}`,
        import_source: payload.source,
        import_notify: payload.notify,
      });
      return { beat_id: stored.id };
    } catch (error) {
      if (!(error instanceof AppError && error.code === "duplicate_beat")) throw error;
      const existing = await repo.findBySha(userId, received.sha256);
      // A retry after a crash that already made this beat finds its own work, not a duplicate.
      if (existing !== null && ctx.attempt > 1 && existing.import_source === payload.source) {
        return { beat_id: existing.id };
      }
      throw new ImportFailure("duplicate_beat", false, { existingTitle: existing?.title ?? null });
    }
  }

  async function handle(payload: ImportBeatPayload, ctx: JobContext) {
    try {
      return await run(payload, ctx);
    } catch (error) {
      if (ctx.signal.aborted || error instanceof AudioBusyError) throw error;
      const failure = toImportFailure(error);
      const lastAttempt = ctx.attempt >= IMPORT_ATTEMPTS;
      if (failure.retryable && !lastAttempt) {
        ctx.logger.warn({ reason: failure.reason, err: failure.cause }, "beat import will retry");
        throw new RetryableJobError(failure.reason, "The beat import failed. Retrying.");
      }
      ctx.logger.info({ reason: failure.reason }, "beat import failed");
      if (ctx.owner_id !== null) await sendFailure(ctx.owner_id, payload, failure);
      throw new PermanentJobError(failure.reason, "The beat could not be imported.");
    }
  }

  async function sendNotice(userId: string, notice: ImportNotice): Promise<void> {
    if (notice.event === "beat_imported") {
      await core.events.enqueue("beat_imported", userId, {
        beat_id: notice.beat.id,
        title: notice.beat.title,
        bpm: notice.beat.bpm,
      });
      return;
    }
    await core.events.enqueue("beat_import_failed", userId, {
      reason: "processing_failed",
      title: null,
    });
  }

  // Audio another module wrote to storage (stems' instrumental) becomes a beat through the upload
  // path. The key stays the caller's to delete.
  async function importFromStorage(
    userId: string,
    key: string,
    fields: StoredAudioFields,
    ctx: JobContext,
  ): Promise<string> {
    const file = await bodyToTemp(
      storage,
      storage.open(key),
      UPLOAD_LIMITS.beat.max_bytes,
      null,
      ctx.signal,
    );
    let received: ReceivedUpload;
    try {
      received = await sniffed(file, null);
    } catch (error) {
      await storage.deleteTemp(file.temp_path);
      throw error;
    }
    try {
      return (await beats.storeReceived(userId, received, fields)).id;
    } catch (error) {
      if (!(error instanceof AppError && error.code === "duplicate_beat")) throw error;
      const existing = await repo.findBySha(userId, received.sha256);
      // A retry after a crash that already made this beat finds its own work, not a duplicate.
      if (existing !== null && ctx.attempt > 1 && existing.import_source === fields.import_source) {
        return existing.id;
      }
      throw error;
    }
  }

  function register(): void {
    core.jobs.register("import_beat", {
      payload_schema: importBeatPayload,
      concurrency: 1,
      timeout_ms: IMPORT_TIMEOUT_MS,
      max_attempts: IMPORT_ATTEMPTS,
      delete_on_success: true,
      handler: handle,
    });
    beats.setImportNoticeSender(sendNotice);
  }

  // Queues an import for whatsapp (FR-BEAT-18); there is no web route. Shares the upload limit.
  async function enqueueImport(userId: string, request: ImportRequest): Promise<JobRef> {
    if (request.source === "youtube" && !config.beats.importYoutube) {
      throw new YoutubeImportOffError();
    }
    await core.limits.hit(UPLOAD_POLICY, userId);
    const urlHash = createHash("sha256").update(request.url).digest("hex");
    return core.jobs.enqueue(
      "import_beat",
      {
        source: request.source,
        url: request.url,
        title: request.title?.slice(0, BEAT_TITLE_MAX) ?? null,
        filename: request.filename?.slice(0, BEAT_TITLE_MAX * 2) ?? null,
        notify: request.notify ?? null,
      },
      userId,
      { dedupe_key: `import_beat:${userId}:${urlHash}` },
    );
  }

  return { register, enqueueImport, importFromStorage };
}

export type BeatImports = ReturnType<typeof createBeatImports>;
