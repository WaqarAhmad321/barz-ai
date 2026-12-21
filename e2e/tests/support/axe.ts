import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

// Every rule axe reports, at any impact, one line per rule with the nodes it hit.
export async function axeViolations(page: Page, where: string): Promise<string[]> {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations.map(
    (violation) =>
      `${where}: ${violation.id} (${violation.impact ?? "unknown"}) ${violation.nodes
        .map((node) => node.target.join(" "))
        .join(", ")}`,
  );
}
