import { sha256Hex } from "./tokens.js";

export function normalizeEmail(email: string): string {
  return email.trim().normalize("NFKC").toLowerCase();
}

// Rate-limit keys carry a hash, so no address is stored in clear.
export function emailRateKey(normalizedEmail: string): string {
  return sha256Hex(normalizedEmail);
}
