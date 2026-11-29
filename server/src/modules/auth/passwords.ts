import { randomBytes } from "node:crypto";
import { argon2id, hash, needsRehash, verify } from "argon2";
import { COMMON_PASSWORDS } from "./common-passwords.js";

// OWASP baseline instead of the library's 64 MiB default: the one server also runs audio DSP.
const ARGON2_OPTIONS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
const DUMMY_PASSWORD_BYTES = 32;

const commonPasswords = new Set(COMMON_PASSWORDS);

export const COMMON_PASSWORD_MESSAGE =
  "This password is too common. Choose one that's harder to guess.";
export const PASSWORD_IS_EMAIL_MESSAGE = "Must not be your email address.";

export function passwordProblems(password: string, email: string): string[] {
  const lowered = password.toLowerCase();
  const address = email.trim().toLowerCase();
  const localPart = address.split("@")[0] ?? address;
  const problems: string[] = [];
  if (commonPasswords.has(lowered)) {
    problems.push(COMMON_PASSWORD_MESSAGE);
  }
  if (lowered === address || lowered === localPart) {
    problems.push(PASSWORD_IS_EMAIL_MESSAGE);
  }
  return problems;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

export function hashNeedsUpgrade(passwordHash: string): boolean {
  return needsRehash(passwordHash, ARGON2_OPTIONS);
}

// Verified for unknown emails so a sign-in costs the same whether or not the account exists.
export function createDummyHash(): Promise<string> {
  return hashPassword(randomBytes(DUMMY_PASSWORD_BYTES).toString("base64url"));
}
