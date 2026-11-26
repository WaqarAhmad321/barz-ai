import type { Seeder } from "../../core/seed.js";
import type { AccountsService } from "./accounts.service.js";

// A public local-demo login, never a secret: the seed refuses to run in production.
export const DEMO_ARTIST_EMAIL = "demo@barz.local";
export const DEMO_ARTIST_PASSWORD = "barz-demo-studio";

export function createAuthSeeder(accounts: AccountsService, env: string): Seeder {
  return async () => {
    if (env === "production") {
      throw new Error("The demo artist is never created in production.");
    }
    const user = await accounts.ensureVerifiedAccount(DEMO_ARTIST_EMAIL, DEMO_ARTIST_PASSWORD);
    return { artist: { id: user.id, email: user.email } };
  };
}
