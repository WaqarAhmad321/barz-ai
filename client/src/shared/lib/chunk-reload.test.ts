import { describe, expect, it, vi } from "vitest";
import { clearChunkReloadMarker, isChunkLoadError, reloadOnceForChunkError } from "./chunk-reload";

describe("chunk reload", () => {
  it("recognises failed dynamic imports from each engine", () => {
    expect(
      isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /a.js")),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Something else"))).toBe(false);
    expect(isChunkLoadError("Failed to fetch dynamically imported module")).toBe(false);
  });

  it("reloads once, then stops so it never loops", () => {
    const reload = vi.fn();
    expect(reloadOnceForChunkError(reload)).toBe(true);
    expect(reloadOnceForChunkError(reload)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
    clearChunkReloadMarker();
    expect(reloadOnceForChunkError(reload)).toBe(true);
  });
});
