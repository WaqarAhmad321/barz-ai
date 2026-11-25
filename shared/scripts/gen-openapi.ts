import { mkdir, writeFile } from "node:fs/promises";
import { OPENAPI_YAML_PATH, renderOpenApiYaml } from "./openapi-yaml.js";

await mkdir(new URL(".", OPENAPI_YAML_PATH), { recursive: true });
await writeFile(OPENAPI_YAML_PATH, renderOpenApiYaml());
console.log(`Wrote ${OPENAPI_YAML_PATH.pathname}`);
