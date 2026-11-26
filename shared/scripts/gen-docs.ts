import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { apiEndpoints, buildOpenApiDocument } from "../src/openapi/index.js";
import { contractsPath, renderContractsMarkdown } from "./contracts-markdown.js";
import { OPENAPI_YAML_PATH, renderOpenApiYaml } from "./openapi-yaml.js";

await mkdir(new URL(".", OPENAPI_YAML_PATH), { recursive: true });
await writeFile(OPENAPI_YAML_PATH, renderOpenApiYaml());
console.log(`Wrote ${fileURLToPath(OPENAPI_YAML_PATH)}`);

for (const [module, markdown] of renderContractsMarkdown(buildOpenApiDocument(apiEndpoints))) {
  await writeFile(contractsPath(module), markdown);
  console.log(`Wrote ${fileURLToPath(contractsPath(module))}`);
}
