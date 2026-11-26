import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { apiEndpoints, buildOpenApiDocument } from "../src/openapi/index.js";
import { contractsPath, renderContractsMarkdown } from "./contracts-markdown.js";
import { OPENAPI_YAML_PATH, renderOpenApiYaml } from "./openapi-yaml.js";

describe("generated API docs (run `pnpm gen:docs` after changing a contract)", () => {
  it("docs/api/openapi.yaml matches the contracts", async () => {
    expect(await readFile(OPENAPI_YAML_PATH, "utf8")).toBe(renderOpenApiYaml());
  });

  it("each module's CONTRACTS.md matches the contracts", async () => {
    for (const [module, markdown] of renderContractsMarkdown(buildOpenApiDocument(apiEndpoints))) {
      expect(await readFile(contractsPath(module), "utf8"), module).toBe(markdown);
    }
  });
});
