import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  findDeclaredSchemas,
  renderSchemaMarkdown,
  schemaPath,
} from "../scripts/schema-markdown.js";

describe("generated schema docs (run `pnpm gen:docs` after changing a model)", () => {
  it("each module's SCHEMA.md matches the Mongoose schemas", async () => {
    for (const [module, markdown] of renderSchemaMarkdown(await findDeclaredSchemas())) {
      expect(await readFile(schemaPath(module), "utf8"), module).toBe(markdown);
    }
  });
});
