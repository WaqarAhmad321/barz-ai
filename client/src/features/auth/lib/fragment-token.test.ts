import { describe, expect, it } from "vitest";
import { readFragmentToken } from "./fragment-token";

describe("readFragmentToken", () => {
  it("reads the token from the fragment", () => {
    expect(readFragmentToken("#token=abc_123-XYZ")).toBe("abc_123-XYZ");
  });

  it.each(["", "#", "#token=", "#other=1", `#token=${"a".repeat(129)}`])("ignores %j", (hash) => {
    expect(readFragmentToken(hash)).toBeNull();
  });
});
