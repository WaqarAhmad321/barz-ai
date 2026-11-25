import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { OPENAPI_YAML_PATH, renderOpenApiYaml } from "./openapi-yaml.js";

describe("docs/api/openapi.yaml", () => {
  it("matches the contracts (run `pnpm gen:docs` after changing a contract)", async () => {
    const committed = await readFile(OPENAPI_YAML_PATH, "utf8");
    expect(committed).toBe(renderOpenApiYaml());
  });
});
