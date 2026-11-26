import { describe, expect, it } from "vitest";
import { determinismReport } from "../determinism/report.js";

declare global {
  interface ImportMeta {
    glob(
      pattern: string,
      options: { query: "?raw"; import: "default"; eager: true },
    ): Record<string, string>;
  }
}

const REPORT_TIMEOUT_MS = 120_000;
const bundles = import.meta.glob("../../data/dist/engine-data.*.txt", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("determinism in the browser (FR-LYR-23)", () => {
  it(
    "produces byte for byte the report Node produces",
    async () => {
      const texts = Object.values(bundles);
      expect(texts).toHaveLength(1);
      const report = determinismReport(texts[0] ?? "");
      expect("document" in globalThis).toBe(true);
      await expect(report).toMatchFileSnapshot("../fixtures/determinism.txt");
    },
    REPORT_TIMEOUT_MS,
  );
});
