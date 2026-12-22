import type { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { AppError } from "../http/errors.js";
import type { ByteRange, Storage } from "../storage/storage.js";
import type { FileRecord } from "./files.repository.js";

const UNSATISFIABLE = -1;
const PREMATURE_CLOSE = "ERR_STREAM_PREMATURE_CLOSE";
const UNABLE_TO_PIPE = "ERR_STREAM_UNABLE_TO_PIPE";

export interface SendFileOptions {
  attachment_name?: string;
  as_attachment?: boolean;
}

export type RangeDecision =
  { kind: "whole" } | { kind: "partial"; range: ByteRange } | { kind: "unsatisfiable" };

// range-parser (through req.range) answers -1 for a range past the end and -2 for a malformed
// header; several ranges and malformed headers get the whole file, as media players expect.
export function decideRange(req: Request, size: number, etag: string): RangeDecision {
  if (req.headers.range === undefined) {
    return { kind: "whole" };
  }
  const ifRange = req.headers["if-range"];
  if (ifRange !== undefined && ifRange !== etag) {
    return { kind: "whole" };
  }
  const parsed = req.range(size);
  if (parsed === UNSATISFIABLE) {
    return { kind: "unsatisfiable" };
  }
  if (parsed === undefined || typeof parsed === "number" || parsed.type !== "bytes") {
    return { kind: "whole" };
  }
  const [only, ...others] = parsed;
  if (only === undefined || others.length > 0) {
    return { kind: "whole" };
  }
  return { kind: "partial", range: { start: only.start, end: only.end } };
}

function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false;
  }
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

const RFC5987_RESERVED = /['()*]/g;
const NOT_PLAIN_ASCII = /[^\x20-\x7e]|["\\%]/g;

// RFC 6266: an ASCII filename for old clients and a UTF-8 filename* for everyone else.
export function attachmentDisposition(name: string): string {
  const fallback = name.replaceAll(NOT_PLAIN_ASCII, "_");
  const encoded = encodeURIComponent(name).replaceAll(
    RFC5987_RESERVED,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function fallbackName(file: FileRecord): string {
  return `barz-${file.kind}-${file.id}.${file.ext}`;
}

// The client hung up before or during the transfer: nothing to answer and nothing to log.
const CLIENT_GONE_CODES: ReadonlySet<unknown> = new Set([PREMATURE_CLOSE, UNABLE_TO_PIPE]);

function isClientGone(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && CLIENT_GONE_CODES.has(Reflect.get(error, "code"))
  );
}

export async function sendBody(source: Readable, destination: Writable): Promise<void> {
  try {
    await pipeline(source, destination);
  } catch (error) {
    if (!isClientGone(error)) {
      throw error;
    }
  }
}

export interface SendStoredFileInput {
  storage: Storage;
  req: Request;
  res: Response;
  file: FileRecord;
  options: SendFileOptions;
}

export async function sendStoredFile(input: SendStoredFileInput): Promise<void> {
  const { storage, req, res, file, options } = input;
  const etag = `"${file.id}"`;
  const size = file.bytes;
  const decision = decideRange(req, size, etag);
  if (decision.kind === "unsatisfiable") {
    throw new AppError(
      "range_not_satisfiable",
      "That part of the file doesn't exist. Reload the player and try again.",
      { headers: { "Content-Range": `bytes */${String(size)}`, "Accept-Ranges": "bytes" } },
    );
  }

  const attachmentName =
    options.attachment_name ??
    (options.as_attachment === true ? (file.download_name ?? fallbackName(file)) : undefined);
  res.set(
    "Content-Disposition",
    attachmentName === undefined ? "inline" : attachmentDisposition(attachmentName),
  );
  res.set({
    "Content-Type": file.mime,
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Cache-Control": "private, no-cache",
    "X-Content-Type-Options": "nosniff",
  });

  if (matchesEtag(req.headers["if-none-match"], etag)) {
    res.status(304).end();
    return;
  }

  const range = decision.kind === "partial" ? decision.range : undefined;
  if (range === undefined) {
    res.status(200).set("Content-Length", String(size));
  } else {
    res.status(206).set({
      "Content-Range": `bytes ${String(range.start)}-${String(range.end)}/${String(size)}`,
      "Content-Length": String(range.end - range.start + 1),
    });
  }
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  await sendBody(storage.open(file.storage_key, range), res);
}
