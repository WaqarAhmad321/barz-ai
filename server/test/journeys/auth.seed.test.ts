import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoCredentialsPath } from "../../src/modules/auth/auth.seed.js";
import { accountOf, buildAuthTestApp, type AuthTestApp } from "./auth.harness.js";

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildAuthTestApp();
});

afterAll(async () => {
  await ctx.close();
});

async function readCredentials(): Promise<{ email: string; password: string }> {
  const text = await readFile(demoCredentialsPath(ctx.config.storage.dir), "utf8");
  const email = /^email: (.+)$/m.exec(text)?.[1] ?? "";
  const password = /^password: (.+)$/m.exec(text)?.[1] ?? "";
  return { email, password };
}

describe("demo account seed", () => {
  it("writes a random password to the credentials file and signs in with it", async () => {
    await ctx.seed();
    const first = await readCredentials();
    expect(first.email).toBe("demo@barz.local");
    expect(first.password.length).toBeGreaterThanOrEqual(24);

    const browser = ctx.agent();
    const response = await browser.post("/auth/sessions", first);
    expect(response.status).toBe(201);
    expect(accountOf(response).email_verified).toBe(true);
  });

  it("makes a new password each run and the old one stops working", async () => {
    await ctx.seed();
    const first = await readCredentials();
    await ctx.seed();
    const second = await readCredentials();
    expect(second.password).not.toBe(first.password);

    expect((await ctx.agent("203.0.113.20").post("/auth/sessions", first)).status).toBe(401);
    expect((await ctx.agent("203.0.113.21").post("/auth/sessions", second)).status).toBe(201);
  });
});
