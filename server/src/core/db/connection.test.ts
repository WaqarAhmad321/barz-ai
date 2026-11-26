import { describe, expect, it } from "vitest";
import { openDatabaseWithRetry } from "./connection.js";

describe("openDatabaseWithRetry", () => {
  it("gives up once the retry window has passed", async () => {
    const started = Date.now();
    const retries: number[] = [];
    await expect(
      openDatabaseWithRetry("mongodb://127.0.0.1:1/unreachable", {
        retryForMs: 1_500,
        retryDelayMs: 100,
        onRetry: (attempt) => retries.push(attempt),
      }),
    ).rejects.toThrow();
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(1_000);
    expect(elapsed).toBeLessThan(5_000);
  });
});
