import { z } from "zod";

const TOKEN_MAX_LENGTH = 128;
const fragmentToken = z.string().min(1).max(TOKEN_MAX_LENGTH);

export function readFragmentToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  const parsed = fragmentToken.safeParse(token);
  return parsed.success ? parsed.data : null;
}
