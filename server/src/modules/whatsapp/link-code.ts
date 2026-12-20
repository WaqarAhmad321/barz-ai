import { createHmac, randomInt } from "node:crypto";
import { WHATSAPP_CODE_LENGTH } from "@barz/shared";

const CODE_SPACE = 10 ** WHATSAPP_CODE_LENGTH;
const LINK_COMMAND = /^link\s+(\d[\d\s-]*)$/i;
const CODE_SEPARATORS = /[\s-]/g;

export function newLinkCode(): string {
  return String(randomInt(0, CODE_SPACE)).padStart(WHATSAPP_CODE_LENGTH, "0");
}

// Keyed with INTEGRATION_TOKEN, so a database read alone can't turn hashes back into codes.
export function hashLinkCode(code: string, key: string): string {
  return createHmac("sha256", key).update(code, "utf8").digest("hex");
}

// `link 123456` (spaces or dashes inside the code allowed) → the digits; anything else → null.
export function parseLinkCommand(text: string): string | null {
  const match = LINK_COMMAND.exec(text.trim());
  return match?.[1] === undefined ? null : match[1].replace(CODE_SEPARATORS, "");
}

export function isWellFormedCode(code: string): boolean {
  return code.length === WHATSAPP_CODE_LENGTH && /^\d+$/.test(code);
}
