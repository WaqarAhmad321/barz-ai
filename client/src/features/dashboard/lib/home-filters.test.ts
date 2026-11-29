import { describe, expect, it } from "vitest";
import { homeSearch, joinPages, parseHomeFilters } from "./home-filters";

describe("home filters", () => {
  it("reads valid filters from the URL", () => {
    const { filters, valid } = parseHomeFilters(
      new URLSearchParams("q=raat&status=writing,mixing&sort=title&archived=1"),
    );
    expect(filters).toEqual({
      q: "raat",
      status: ["writing", "mixing"],
      sort: "title",
      archived: true,
    });
    expect(valid).toBe(true);
  });

  it("falls back to defaults for invalid values and says the URL needs fixing", () => {
    const { filters, valid } = parseHomeFilters(
      new URLSearchParams("status=done,writing&sort=random&archived=yes"),
    );
    expect(filters).toEqual({ q: "", status: ["writing"], sort: "recent", archived: false });
    expect(valid).toBe(false);
    expect(homeSearch(filters).toString()).toBe("status=writing");
  });

  it("joins pages without duplicates", () => {
    const joined = joinPages([
      { items: [{ id: "a" }, { id: "b" }] },
      { items: [{ id: "b" }, { id: "c" }] },
    ]);
    expect(joined.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });
});
