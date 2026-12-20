import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { createWriteStream } from "node:fs";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Storage } from "../storage/storage.js";
import { isPublicAddress } from "./address.js";

const DEFAULT_PORT = "";
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const SNIFF_BYTES = 4100;
const SERVER_ERROR_MIN = 500;

export type UnsafeUrlReason = "scheme" | "address" | "content_type" | "too_large" | "origin";

export class UnsafeUrlError extends Error {
  readonly reason: UnsafeUrlReason;

  constructor(reason: UnsafeUrlReason) {
    super(`The link was refused: ${reason}.`);
    this.name = "UnsafeUrlError";
    this.reason = reason;
  }
}

// A network failure, a timeout or an error status; retrying may help when `retryable`.
export class DownloadFailedError extends Error {
  readonly retryable: boolean;

  constructor(retryable: boolean, options: { cause?: unknown } = {}) {
    super("The download failed.", options);
    this.name = "DownloadFailedError";
    this.retryable = retryable;
  }
}

export interface DownloadedFile {
  temp_path: string;
  bytes: number;
  sha256: string;
  head: Buffer;
  content_type: string | null;
}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface PinnedRequest {
  url: URL;
  address: ResolvedAddress;
  signal: AbortSignal;
}

// The process edge of the safe downloader: name resolution and the HTTPS connection to one
// already-checked address. Tests replace both.
export interface DownloadNetwork {
  resolve(hostname: string): Promise<ResolvedAddress[]>;
  open(request: PinnedRequest): Promise<IncomingMessage>;
}

export interface SafeDownloadOptions {
  max_bytes: number;
  timeout_ms: number;
  accept: readonly string[];
  signal?: AbortSignal;
}

export interface MediaFetchOptions {
  origin: string;
  api_key: string | null;
  max_bytes: number;
  timeout_ms: number;
  signal?: AbortSignal;
}

// Answers with the checked address only, so the socket can't connect anywhere the check didn't
// see (no second DNS answer, no rebinding between check and connect).
export function pinnedLookup(address: ResolvedAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all === true) {
      callback(null, [address]);
    } else {
      callback(null, address.address, address.family);
    }
  };
}

function openPinned({ url, address, signal }: PinnedRequest): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, {
      method: "GET",
      agent: false,
      lookup: pinnedLookup(address),
      ...(isIP(url.hostname) === 0 ? { servername: url.hostname } : {}),
      headers: { accept: "*/*", "user-agent": "BARZ-AI-beat-import" },
      signal,
    });
    req.once("response", resolve);
    req.once("error", reject);
    req.end();
  });
}

async function resolvePublic(hostname: string): Promise<ResolvedAddress[]> {
  const answers = await dnsLookup(hostname, { all: true, order: "verbatim" });
  return answers.map(({ address, family }) => ({ address, family }));
}

export const realDownloadNetwork: DownloadNetwork = { resolve: resolvePublic, open: openPinned };

function hostOf(url: URL): string {
  return url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
}

// https on the default port, no user-info.
export function checkLinkShape(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("scheme");
  }
  if (
    url.protocol !== "https:" ||
    url.port !== DEFAULT_PORT ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new UnsafeUrlError("scheme");
  }
  return url;
}

async function checkedAddress(url: URL, network: DownloadNetwork): Promise<ResolvedAddress> {
  const host = hostOf(url);
  let addresses: ResolvedAddress[];
  if (isIP(host) === 0) {
    try {
      addresses = await network.resolve(host);
    } catch (error) {
      throw new DownloadFailedError(false, { cause: error });
    }
  } else {
    addresses = [{ address: host, family: isIP(host) }];
  }
  const first = addresses[0];
  if (first === undefined || !addresses.every(({ address }) => isPublicAddress(address))) {
    throw new UnsafeUrlError("address");
  }
  return first;
}

function contentTypeOf(response: IncomingMessage): string | null {
  const header = response.headers["content-type"];
  const type = header?.split(";")[0]?.trim().toLowerCase();
  return type === undefined || type === "" ? null : type;
}

function declaredBytes(response: IncomingMessage): number | null {
  const header = response.headers["content-length"];
  return header !== undefined && /^\d+$/.test(header) ? Number(header) : null;
}

class CappedSink extends Transform {
  private readonly hash = createHash("sha256");
  private readonly headParts: Buffer[] = [];
  private headBytes = 0;
  private readonly maxBytes: number;
  bytes = 0;

  constructor(maxBytes: number) {
    super();
    this.maxBytes = maxBytes;
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null, data?: Buffer) => void,
  ): void {
    this.bytes += chunk.length;
    if (this.bytes > this.maxBytes) {
      callback(new UnsafeUrlError("too_large"));
      return;
    }
    this.hash.update(chunk);
    if (this.headBytes < SNIFF_BYTES) {
      const part = chunk.subarray(0, SNIFF_BYTES - this.headBytes);
      this.headParts.push(part);
      this.headBytes += part.length;
    }
    callback(null, chunk);
  }

  sha256(): string {
    return this.hash.digest("hex");
  }

  head(): Buffer {
    return Buffer.concat(this.headParts);
  }
}

// Streams a body into a fresh temp file under the storage root, cut at max_bytes. The temp file
// is gone on every failure.
export async function bodyToTemp(
  storage: Storage,
  body: Readable,
  maxBytes: number,
  contentType: string | null,
  signal: AbortSignal,
): Promise<DownloadedFile> {
  const tempPath = await storage.newTempPath();
  const sink = new CappedSink(maxBytes);
  try {
    await pipeline([body, sink, createWriteStream(tempPath, { flush: true })], { signal });
  } catch (error) {
    await storage.deleteTemp(tempPath);
    if (error instanceof UnsafeUrlError) throw error;
    throw new DownloadFailedError(true, { cause: error });
  }
  return {
    temp_path: tempPath,
    bytes: sink.bytes,
    sha256: sink.sha256(),
    head: sink.head(),
    content_type: contentType,
  };
}

function deadline(timeoutMs: number, outer: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return outer === undefined ? timeout : AbortSignal.any([timeout, outer]);
}

async function openFollowingRedirects(
  start: URL,
  network: DownloadNetwork,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  let url = start;
  for (let hop = 0; ; hop += 1) {
    const address = await checkedAddress(url, network);
    let response: IncomingMessage;
    try {
      response = await network.open({ url, address, signal });
    } catch (error) {
      throw new DownloadFailedError(true, { cause: error });
    }
    const status = response.statusCode ?? 0;
    if (!REDIRECT_STATUSES.has(status)) return response;
    response.resume();
    const location = response.headers.location;
    if (location === undefined || hop >= MAX_REDIRECTS) {
      throw new DownloadFailedError(false);
    }
    url = checkLinkShape(new URL(location, url));
  }
}

// Fetches a link an artist sent without letting it reach this host or the internal network
// (core FR-CORE-27). The link itself is never logged.
export async function safeDownload(
  deps: { storage: Storage; network: DownloadNetwork },
  link: string,
  options: SafeDownloadOptions,
): Promise<DownloadedFile> {
  const url = checkLinkShape(link);
  const signal = deadline(options.timeout_ms, options.signal);
  const response = await openFollowingRedirects(url, deps.network, signal);
  const status = response.statusCode ?? 0;
  if (status < 200 || status >= 300) {
    response.resume();
    throw new DownloadFailedError(status >= SERVER_ERROR_MIN);
  }
  const contentType = contentTypeOf(response);
  if (contentType === null || !options.accept.some((prefix) => contentType.startsWith(prefix))) {
    response.destroy();
    throw new UnsafeUrlError("content_type");
  }
  const declared = declaredBytes(response);
  if (declared !== null && declared > options.max_bytes) {
    response.destroy();
    throw new UnsafeUrlError("too_large");
  }
  return bodyToTemp(deps.storage, response, options.max_bytes, contentType, signal);
}

// Fetches a WhatsApp attachment from the gateway: only from its one origin, with its API key and
// no redirects (whatsapp spec §7 rule 9).
export async function fetchMedia(
  deps: { storage: Storage },
  link: string,
  options: MediaFetchOptions,
): Promise<DownloadedFile> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new UnsafeUrlError("origin");
  }
  if (url.origin !== options.origin || url.username !== "" || url.password !== "") {
    throw new UnsafeUrlError("origin");
  }
  const signal = deadline(options.timeout_ms, options.signal);
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: options.api_key === null ? {} : { "X-Api-Key": options.api_key },
    });
  } catch (error) {
    throw new DownloadFailedError(true, { cause: error });
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    throw new DownloadFailedError(response.status >= SERVER_ERROR_MIN);
  }
  const length = response.headers.get("content-length");
  if (length !== null && /^\d+$/.test(length) && Number(length) > options.max_bytes) {
    await response.body.cancel();
    throw new UnsafeUrlError("too_large");
  }
  return bodyToTemp(
    deps.storage,
    Readable.fromWeb(response.body),
    options.max_bytes,
    response.headers.get("content-type"),
    signal,
  );
}
