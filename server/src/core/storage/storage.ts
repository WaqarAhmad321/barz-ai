import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, rename, stat, statfs, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { FILE_KINDS, type FileKind } from "@barz/shared";
import { InvalidStorageKeyError, assertStorageKey, isStorageKey, newStorageKey } from "./keys.js";

const TEMP_DIR = "tmp";
const TEMP_SUFFIX = ".part";
const PROBE_PREFIX = "probe-";
const ENOENT = "ENOENT";

export interface ByteRange {
  start: number;
  end: number;
}

export interface StoredObject {
  bytes: number;
  sha256: string;
}

export interface ObjectStat {
  bytes: number;
  modified_at: Date;
}

export interface ListedObject extends ObjectStat {
  key: string;
}

export interface TempFile {
  path: string;
  modified_at: Date;
}

export interface Storage {
  readonly root: string;
  checkWritable(): Promise<void>;
  newKey(kind: FileKind, ext: string): string;
  put(key: string, source: Buffer | Readable): Promise<StoredObject>;
  newTempPath(): Promise<string>;
  moveIn(tempPath: string, key: string): Promise<void>;
  deleteTemp(tempPath: string): Promise<void>;
  open(key: string, range?: ByteRange): Readable;
  stat(key: string): Promise<ObjectStat | null>;
  delete(key: string): Promise<void>;
  listObjects(): AsyncIterable<ListedObject>;
  listTemp(): AsyncIterable<TempFile>;
  freeBytes(): Promise<number>;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === ENOENT;
}

async function statOrNull(path: string): Promise<ObjectStat | null> {
  try {
    const info = await stat(path);
    return info.isFile() ? { bytes: info.size, modified_at: info.mtime } : null;
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

async function entriesOf(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  }
}

function hashing(onDone: (stored: StoredObject) => void): Transform {
  const hash = createHash("sha256");
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      bytes += chunk.length;
      callback(null, chunk);
    },
    flush(callback) {
      onDone({ bytes, sha256: hash.digest("hex") });
      callback();
    },
  });
}

export function createDiskStorage(rootDir: string): Storage {
  const root = resolve(rootDir);
  const tempDir = join(root, TEMP_DIR);

  function pathOf(key: string): string {
    assertStorageKey(key);
    const path = resolve(root, key);
    if (!path.startsWith(root + sep)) {
      throw new InvalidStorageKeyError();
    }
    return path;
  }

  function tempPathOf(tempPath: string): string {
    const path = resolve(tempPath);
    if (dirname(path) !== tempDir || !path.endsWith(TEMP_SUFFIX)) {
      throw new InvalidStorageKeyError();
    }
    return path;
  }

  async function newTempPath(): Promise<string> {
    await mkdir(tempDir, { recursive: true });
    return join(tempDir, `${randomBytes(16).toString("hex")}${TEMP_SUFFIX}`);
  }

  async function moveIn(tempPath: string, key: string): Promise<void> {
    const target = pathOf(key);
    const source = tempPathOf(tempPath);
    await mkdir(dirname(target), { recursive: true });
    await rename(source, target);
  }

  async function deleteTemp(tempPath: string): Promise<void> {
    try {
      await unlink(tempPathOf(tempPath));
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
  }

  return {
    root,

    async checkWritable() {
      const probe = join(tempDir, `${PROBE_PREFIX}${randomBytes(8).toString("hex")}${TEMP_SUFFIX}`);
      await mkdir(tempDir, { recursive: true });
      const handle = await open(probe, "w");
      await handle.close();
      await unlink(probe);
    },

    newKey: newStorageKey,

    async put(key, source) {
      pathOf(key);
      const tempPath = await newTempPath();
      let stored: StoredObject = { bytes: 0, sha256: "" };
      try {
        await pipeline(
          Buffer.isBuffer(source) ? Readable.from([source]) : source,
          hashing((result) => {
            stored = result;
          }),
          createWriteStream(tempPath, { flush: true }),
        );
        await moveIn(tempPath, key);
      } catch (error) {
        await deleteTemp(tempPath);
        throw error;
      }
      return stored;
    },

    newTempPath,
    moveIn,
    deleteTemp,

    open(key, range) {
      const path = pathOf(key);
      return range === undefined
        ? createReadStream(path)
        : createReadStream(path, { start: range.start, end: range.end });
    },

    stat(key) {
      return statOrNull(pathOf(key));
    },

    async delete(key) {
      try {
        await unlink(pathOf(key));
      } catch (error) {
        if (!isMissing(error)) {
          throw error;
        }
      }
    },

    async *listObjects() {
      for (const kind of FILE_KINDS) {
        for (const prefix of await entriesOf(join(root, kind))) {
          for (const name of await entriesOf(join(root, kind, prefix))) {
            const key = `${kind}/${prefix}/${name}`;
            if (!isStorageKey(key)) {
              continue;
            }
            const info = await statOrNull(join(root, key));
            if (info !== null) {
              yield { key, ...info };
            }
          }
        }
      }
    },

    async *listTemp() {
      for (const name of await entriesOf(tempDir)) {
        if (!name.endsWith(TEMP_SUFFIX)) {
          continue;
        }
        const path = join(tempDir, name);
        const info = await statOrNull(path);
        if (info !== null) {
          yield { path, modified_at: info.modified_at };
        }
      }
    },

    async freeBytes() {
      const info = await statfs(root);
      return info.bavail * info.bsize;
    },
  };
}
