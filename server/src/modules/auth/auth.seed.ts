import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Seeder } from "../../core/seed.js";
import type { AccountsService } from "./accounts.service.js";

export const DEMO_ARTIST_EMAIL = "demo@barz.local";
export const DEMO_CREDENTIALS_FILE = "demo-credentials.txt";
const DEMO_PASSWORD_BYTES = 18;
const CREDENTIALS_FILE_MODE = 0o600;

export function demoCredentialsPath(storageDir: string): string {
  return join(dirname(resolve(storageDir)), DEMO_CREDENTIALS_FILE);
}

export function createAuthSeeder(
  accounts: AccountsService,
  env: string,
  credentialsPath: string,
): Seeder {
  return async () => {
    if (env === "production") {
      throw new Error("The demo artist is never created in production.");
    }
    const password = randomBytes(DEMO_PASSWORD_BYTES).toString("base64url");
    const user = await accounts.ensureVerifiedAccount(DEMO_ARTIST_EMAIL, password);
    await mkdir(dirname(credentialsPath), { recursive: true });
    await writeFile(credentialsPath, `email: ${user.email}\npassword: ${password}\n`, {
      mode: CREDENTIALS_FILE_MODE,
    });
    return { artist: { id: user.id, email: user.email } };
  };
}
