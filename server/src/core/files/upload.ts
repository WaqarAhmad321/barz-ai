import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { basename } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import busboy from "busboy";
import type { Request } from "express";
import { fileTypeFromBuffer } from "file-type";
import { UPLOAD_LIMITS, type UploadKind } from "@barz/shared";
import { AppError, PayloadTooLargeError, UnsupportedMediaTypeError } from "../http/errors.js";
import type { Storage } from "../storage/storage.js";
import { DOWNLOAD_NAME_MAX_LENGTH } from "./file.model.js";

export const FILE_FIELD = "file";
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const MAX_TEXT_FIELDS = 10;
const MAX_TEXT_FIELD_BYTES = 16 * 1024;
const MAX_PARTS = MAX_TEXT_FIELDS + 1;
const SNIFF_BYTES = 4100;
const MULTIPART = "multipart/form-data";
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;

export interface ReceivedUpload {
  kind: UploadKind;
  temp_path: string;
  bytes: number;
  sha256: string;
  mime: string;
  ext: string;
  download_name: string | null;
  fields: Readonly<Record<string, string>>;
}

export function uploadMissing(): AppError {
  return new AppError(
    "upload_missing",
    "Send exactly one file in a multipart part named file, then try again.",
  );
}

function tooLarge(kind: UploadKind): PayloadTooLargeError {
  const mib = UPLOAD_LIMITS[kind].max_bytes / (1024 * 1024);
  return new PayloadTooLargeError(
    "file_too_large",
    `That file is over the ${mib} MB limit. Choose a smaller file.`,
  );
}

function unsupportedFormat(kind: UploadKind): UnsupportedMediaTypeError {
  const limits = UPLOAD_LIMITS[kind];
  const kinds = kind === "avatar" ? "a JPEG, PNG or WebP image" : "an audio file";
  return new UnsupportedMediaTypeError(
    `That file isn't ${kinds}. Allowed types: ${limits.extensions.join(", ")}.`,
    limits.unsupported_code,
  );
}

function fieldRejected(): AppError {
  return new AppError(
    "validation_failed",
    `Send at most ${MAX_TEXT_FIELDS} text fields of at most 16 KiB each with the file.`,
  );
}

export function sanitizeDownloadName(filename: string | undefined): string | null {
  if (filename === undefined) {
    return null;
  }
  const name = basename(filename.replaceAll("\\", "/"))
    .replaceAll(CONTROL_CHARACTERS, "")
    .replaceAll(/[/\\:*?"<>|]/g, "_")
    .trim()
    .replace(/^\.+/, "");
  const trimmed = Array.from(name).slice(0, DOWNLOAD_NAME_MAX_LENGTH).join("");
  return trimmed === "" ? null : trimmed;
}

function declaredLength(req: Request): number | null {
  const header = req.headers["content-length"];
  return typeof header === "string" && /^\d+$/.test(header) ? Number(header) : null;
}

class FilePartSink extends Transform {
  private readonly hash = createHash("sha256");
  private readonly head: Buffer[] = [];
  private headBytes = 0;
  bytes = 0;

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
    this.hash.update(chunk);
    this.bytes += chunk.length;
    if (this.headBytes < SNIFF_BYTES) {
      this.head.push(chunk.subarray(0, SNIFF_BYTES - this.headBytes));
      this.headBytes += Math.min(chunk.length, SNIFF_BYTES - this.headBytes);
    }
    this.push(chunk);
    callback();
  }

  sha256(): string {
    return this.hash.digest("hex");
  }

  headBuffer(): Buffer {
    return Buffer.concat(this.head);
  }
}

interface FilePart {
  sink: FilePartSink;
  stream: Readable & { truncated?: boolean };
  filename: string | undefined;
  written: Promise<void>;
}

export interface ReceiveUploadDeps {
  storage: Storage;
  checkQuota(ownerId: string, bytes: number): Promise<void>;
}

// One file part named "file", streamed to a temp file with the kind's cap; the caller either
// stores it or discards it. Nothing is recorded here.
export async function receiveUpload(
  deps: ReceiveUploadDeps,
  req: Request,
  ownerId: string,
  kind: UploadKind,
): Promise<ReceivedUpload> {
  // A client that keeps sending after an early 413 or drops mid-upload makes Node emit "aborted"
  // on the request once nothing reads it; without a listener that is an uncaught error.
  req.on("error", () => undefined);
  if (req.is(MULTIPART) !== MULTIPART) {
    throw new UnsupportedMediaTypeError(
      "Send the file as multipart/form-data with one part named file.",
    );
  }
  const limits = UPLOAD_LIMITS[kind];
  const declared = declaredLength(req);
  if (declared !== null && declared > limits.max_bytes + MULTIPART_OVERHEAD_BYTES) {
    throw tooLarge(kind);
  }
  await deps.checkQuota(ownerId, Math.max(0, (declared ?? 0) - MULTIPART_OVERHEAD_BYTES));

  let parser: busboy.Busboy;
  try {
    parser = busboy({
      headers: req.headers,
      limits: {
        files: 1,
        fileSize: limits.max_bytes,
        fields: MAX_TEXT_FIELDS,
        fieldSize: MAX_TEXT_FIELD_BYTES,
        parts: MAX_PARTS,
      },
    });
  } catch {
    throw uploadMissing();
  }

  const tempPath = await deps.storage.newTempPath();
  const fields: Record<string, string> = {};
  const state: { failure: AppError | null; part: FilePart | null } = { failure: null, part: null };
  const fail = (error: AppError) => {
    state.failure ??= error;
  };

  parser.on("file", (name, stream, info) => {
    if (name !== FILE_FIELD || state.part !== null) {
      fail(uploadMissing());
      stream.resume();
      return;
    }
    const sink = new FilePartSink();
    stream.on("limit", () => {
      fail(tooLarge(kind));
    });
    const written = pipeline(stream, sink, createWriteStream(tempPath, { flush: true }));
    written.catch(() => undefined);
    state.part = { sink, stream, filename: info.filename, written };
  });
  parser.on("field", (name, value, info) => {
    if (info.nameTruncated || info.valueTruncated) {
      fail(fieldRejected());
      return;
    }
    fields[name] = value;
  });
  parser.on("filesLimit", () => {
    fail(uploadMissing());
  });
  parser.on("fieldsLimit", () => {
    fail(fieldRejected());
  });
  parser.on("partsLimit", () => {
    fail(fieldRejected());
  });

  try {
    await pipeline(req, parser);
    const { part } = state;
    if (part === null) {
      fail(uploadMissing());
    } else {
      await part.written;
      if (part.stream.truncated === true) {
        fail(tooLarge(kind));
      }
    }
    if (state.failure !== null || part === null) {
      throw state.failure ?? uploadMissing();
    }
    if (part.sink.bytes === 0) {
      throw uploadMissing();
    }
    const detected = await fileTypeFromBuffer(part.sink.headBuffer());
    if (detected === undefined || !limits.extensions.some((ext) => ext === detected.ext)) {
      throw unsupportedFormat(kind);
    }
    await deps.checkQuota(ownerId, part.sink.bytes);
    return {
      kind,
      temp_path: tempPath,
      bytes: part.sink.bytes,
      sha256: part.sink.sha256(),
      mime: detected.mime,
      ext: detected.ext,
      download_name: sanitizeDownloadName(part.filename),
      fields,
    };
  } catch (error) {
    req.unpipe(parser);
    parser.destroy();
    await deps.storage.deleteTemp(tempPath);
    if (error instanceof AppError) {
      throw error;
    }
    if (req.destroyed || !req.complete) {
      throw new UploadAbortedError({ cause: error });
    }
    throw uploadMissing();
  }
}

export class UploadAbortedError extends AppError {
  constructor(options: { cause?: unknown } = {}) {
    super("upload_missing", "The upload was cut off before it finished. Try again.", options);
  }
}
