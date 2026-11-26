import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { findDeclaredSchemas, renderSchemaMarkdown, schemaPath } from "./schema-markdown.js";

for (const [module, markdown] of renderSchemaMarkdown(await findDeclaredSchemas())) {
  await writeFile(schemaPath(module), markdown);
  console.log(`Wrote ${fileURLToPath(schemaPath(module))}`);
}
