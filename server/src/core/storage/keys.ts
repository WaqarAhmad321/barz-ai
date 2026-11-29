import { randomBytes } from "node:crypto";
import { FILE_KINDS, type FileKind } from "@barz/shared";

const KEY_HEX_BYTES = 16;
const EXT_PATTERN = /^[a-z0-9]{1,8}$/;
const KEY_PATTERN = new RegExp(
  `^(${FILE_KINDS.join("|")})/([0-9a-f]{2})/([0-9a-f]{${KEY_HEX_BYTES * 2}})\\.([a-z0-9]{1,8})$`,
);

export class InvalidStorageKeyError extends Error {
  constructor() {
    super("The storage key does not match the key pattern.");
    this.name = "InvalidStorageKeyError";
  }
}

export function newStorageKey(kind: FileKind, ext: string): string {
  if (!EXT_PATTERN.test(ext)) {
    throw new InvalidStorageKeyError();
  }
  const hex = randomBytes(KEY_HEX_BYTES).toString("hex");
  return `${kind}/${hex.slice(0, 2)}/${hex}.${ext}`;
}

export function isStorageKey(key: string): boolean {
  const match = KEY_PATTERN.exec(key);
  return match !== null && match[3]?.startsWith(match[2] ?? "-") === true;
}

export function assertStorageKey(key: string): void {
  if (!isStorageKey(key)) {
    throw new InvalidStorageKeyError();
  }
}
