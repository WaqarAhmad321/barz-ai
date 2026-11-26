import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { DAKSHINA, DAKSHINA_TAR, type Source, type SourceFile } from "./sources.js";

const TAR_BLOCK = 512;
const ZIP_EOCD = 0x06054b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_DEFLATE = 8;
const ZIP_STORED = 0;

export function sha256Of(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function cachedOk(path: string, sha256: string): boolean {
  return existsSync(path) && sha256Of(readFileSync(path)) === sha256;
}

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed (${response.status}) for ${url}; check the network and the pinned URL.`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Downloads one pinned file into the cache unless a copy with the pinned hash is already there; refuses a hash mismatch. */
export async function fetchPinned(cache: string, file: SourceFile): Promise<string> {
  const path = join(cache, file.name);
  if (cachedOk(path, file.sha256)) return path;
  const bytes = await download(file.url);
  const actual = sha256Of(bytes);
  if (actual !== file.sha256) {
    throw new Error(`${file.name} hash ${actual} does not match the pinned ${file.sha256}; the source changed upstream, so review it before re-pinning.`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  return path;
}

function octal(bytes: Uint8Array, start: number, length: number): number {
  const text = new TextDecoder().decode(bytes.subarray(start, start + length)).replace(/\0.*$/su, "").trim();
  return text.length === 0 ? 0 : Number.parseInt(text, 8);
}

function cString(bytes: Uint8Array, start: number, length: number): string {
  return new TextDecoder().decode(bytes.subarray(start, start + length)).replace(/\0.*$/su, "");
}

/** Streams the 2 GB Dakshina tar through a hash and a minimal ustar reader, keeping only the members the build uses. */
async function fetchDakshina(cache: string): Promise<void> {
  const wanted = new Map(DAKSHINA.files.map((file) => [`${DAKSHINA_TAR.prefix}${file.name}`, file]));
  const response = await fetch(DAKSHINA_TAR.url);
  if (!response.ok || response.body === null) throw new Error(`Dakshina download failed (${response.status}); retry later.`);
  const hash = createHash("sha256");
  const kept = new Map<string, Uint8Array[]>();
  let pending: Uint8Array = new Uint8Array(0);
  let member: { name: string; remaining: number; padding: number } | null = null;
  const reader = response.body.getReader();
  for (;;) {
    const next: unknown = await reader.read();
    if (typeof next !== "object" || next === null || !("done" in next) || next.done === true) break;
    const value = "value" in next ? next.value : undefined;
    if (!(value instanceof Uint8Array)) throw new Error("The Dakshina download sent a chunk that is not bytes.");
    hash.update(value);
    const joined = new Uint8Array(pending.length + value.length);
    joined.set(pending);
    joined.set(value, pending.length);
    let offset = 0;
    for (;;) {
      if (member !== null) {
        const take = Math.min(member.remaining, joined.length - offset);
        if (take > 0 && wanted.has(member.name)) {
          const parts = kept.get(member.name) ?? [];
          parts.push(joined.slice(offset, offset + take));
          kept.set(member.name, parts);
        }
        member.remaining -= take;
        offset += take;
        if (member.remaining > 0) break;
        const skip = Math.min(member.padding, joined.length - offset);
        member.padding -= skip;
        offset += skip;
        if (member.padding > 0) break;
        member = null;
      }
      if (joined.length - offset < TAR_BLOCK) break;
      const header = joined.subarray(offset, offset + TAR_BLOCK);
      offset += TAR_BLOCK;
      const name = cString(header, 0, 100);
      if (name.length === 0) continue;
      const prefix = cString(header, 345, 155);
      const size = octal(header, 124, 12);
      const full = prefix.length > 0 ? `${prefix}/${name}` : name;
      member = { name: full, remaining: size, padding: (TAR_BLOCK - (size % TAR_BLOCK)) % TAR_BLOCK };
    }
    pending = joined.slice(offset);
  }
  const actual = hash.digest("hex");
  if (actual !== DAKSHINA_TAR.sha256) throw new Error(`Dakshina tar hash ${actual} does not match the pinned ${DAKSHINA_TAR.sha256}.`);
  for (const [name, file] of wanted) {
    const parts = kept.get(name) ?? [];
    const bytes = Buffer.concat(parts);
    if (sha256Of(bytes) !== file.sha256) throw new Error(`Dakshina member ${file.name} does not match its pinned hash.`);
    const path = join(cache, "dakshina", file.name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

export async function fetchDakshinaMembers(cache: string): Promise<string> {
  const root = join(cache, "dakshina");
  const complete = DAKSHINA.files.every((file) => cachedOk(join(root, file.name), file.sha256));
  if (!complete) await fetchDakshina(cache);
  return root;
}

/** The single file inside a zip archive, found through the central directory so a data descriptor does not matter. */
export function unzipSingle(zip: Uint8Array): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let index = zip.length - 22; index >= 0; index--) {
    if (view.getUint32(index, true) === ZIP_EOCD) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("The zip archive has no end-of-directory record.");
  const central = view.getUint32(eocd + 16, true);
  if (view.getUint32(central, true) !== ZIP_CENTRAL) throw new Error("The zip central directory is malformed.");
  const method = view.getUint16(central + 10, true);
  const compressed = view.getUint32(central + 20, true);
  const local = view.getUint32(central + 42, true);
  const nameLength = view.getUint16(local + 26, true);
  const extraLength = view.getUint16(local + 28, true);
  const start = local + 30 + nameLength + extraLength;
  const data = zip.subarray(start, start + compressed);
  if (method === ZIP_STORED) return data;
  if (method === ZIP_DEFLATE) return inflateRawSync(data);
  throw new Error(`Unsupported zip compression method ${method}.`);
}

/** Confirms each source still states the licence the NOTICE records. */
export async function checkLicence(source: Source, dakshinaRoot: string): Promise<void> {
  const { url, phrase } = source.licence_check;
  const text = url.startsWith("dakshina:")
    ? readFileSync(join(dakshinaRoot, url.slice("dakshina:".length)), "utf8")
    : new TextDecoder().decode(await download(url));
  if (!text.includes(phrase)) {
    throw new Error(`${source.name} no longer states "${phrase}" at ${url}; review its licence before building.`);
  }
}
