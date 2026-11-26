import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { determinismReport } from "../determinism/report.js";
import { bundlePath } from "./helpers.js";

/** Building the report runs two 400-bar analyses and both packs' finders. */
const REPORT_TIMEOUT_MS = 60_000;

describe("determinism in Node (FR-LYR-23)", () => {
  it(
    "matches the golden report the browser run checks too",
    async () => {
      const report = determinismReport(readFileSync(bundlePath(), "utf8"));
      expect(determinismReport(readFileSync(bundlePath(), "utf8"))).toBe(report);
      await expect(report).toMatchFileSnapshot("../fixtures/determinism.txt");
    },
    REPORT_TIMEOUT_MS,
  );
});
