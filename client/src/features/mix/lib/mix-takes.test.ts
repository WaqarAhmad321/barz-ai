import { describe, expect, it } from "vitest";
import type { Take } from "@barz/shared";
import { mixFixture, mixTrackFixture } from "../../../../test/mix-sample";
import { starredOutside, unusedTakes } from "./mix-takes";

type Fixture = Pick<Take, "id" | "name" | "role" | "is_best" | "status" | "created_at">;

const take = (number: number, changes: Partial<Fixture> = {}): Fixture => ({
  id: `take-${String(number)}`,
  name: `Take ${String(number)}`,
  role: "main",
  is_best: false,
  status: "ready",
  created_at: `2026-12-22T10:0${String(number)}:00.000Z`,
  ...changes,
});

const main = mixTrackFixture({ id: "t-main", role: "main", take_id: "take-1" });

describe("takes for the mix", () => {
  it("offers the ready takes the mix doesn't use, newest first", () => {
    const takes = [
      take(1),
      take(2),
      take(3, { status: "failed" }),
      take(4, { status: "processing" }),
      take(5, { role: "adlib" }),
    ];
    const mix = mixFixture({ tracks: [main] });
    expect(unusedTakes(mix, takes).map((item) => item.id)).toEqual(["take-5", "take-2"]);
  });

  it("points a starred take at the one strip of its role, or adds it", () => {
    const starred = take(2, { is_best: true });
    const only = starredOutside(mixFixture({ tracks: [main] }), [take(1), starred]);
    expect(only.map((item) => [item.take.id, item.track?.id])).toEqual([["take-2", "t-main"]]);

    expect(starredOutside(mixFixture({ tracks: [] }), [starred])[0]?.track).toBeNull();
    const second = mixTrackFixture({ id: "t-main-2", role: "main", take_id: "take-3" });
    expect(starredOutside(mixFixture({ tracks: [main, second] }), [starred])[0]?.track).toBeNull();
  });

  it("stays quiet when the starred take is in the mix", () => {
    expect(
      starredOutside(mixFixture({ tracks: [main] }), [take(1, { is_best: true }), take(2)]),
    ).toEqual([]);
  });
});
