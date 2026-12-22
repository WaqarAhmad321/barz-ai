import { describe, expect, it } from "vitest";
import type { Draft } from "@barz/shared";
import {
  decideNextAction,
  deriveStepStatuses,
  hasMainTake,
  masterProgress,
  mixSetup,
  progressInput,
  type SongProgressInput,
} from "./song-progress";

const EMPTY: SongProgressInput = {
  idea_described: false,
  filled_bars: 0,
  has_beat: false,
  beat_line: "",
  beat_settling: false,
  has_main_take: false,
  take_count: 0,
  takes_settling: false,
  split: "none",
  stem_count: 0,
  mix_setup: "unknown",
  has_mix: false,
  has_master: false,
  mastering: false,
  finished: false,
};

const WRITTEN: SongProgressInput = { ...EMPTY, idea_described: true, filled_bars: 16 };
const WITH_BEAT: SongProgressInput = {
  ...WRITTEN,
  has_beat: true,
  beat_line: "100 BPM, Raat Ki Shift",
};
const RECORDED: SongProgressInput = { ...WITH_BEAT, has_main_take: true, take_count: 2 };
const MIXED: SongProgressInput = { ...RECORDED, has_mix: true };
const MASTERED: SongProgressInput = { ...MIXED, has_master: true };

describe("deriveStepStatuses", () => {
  it("names the beat once its tempo is known", () => {
    expect(deriveStepStatuses(EMPTY).beat).toEqual({ state: "todo", line: "No beat yet" });
    expect(deriveStepStatuses({ ...WITH_BEAT, beat_settling: true }).beat).toEqual({
      state: "working",
      line: "Finding the tempo",
    });
    expect(deriveStepStatuses(WITH_BEAT).beat).toEqual({
      state: "done",
      line: "100 BPM, Raat Ki Shift",
    });
  });

  it("shows a fresh song as not started, with stems optional", () => {
    const statuses = deriveStepStatuses(EMPTY);
    expect(statuses.idea).toEqual({ state: "todo", line: "Add the brief" });
    expect(statuses.write).toEqual({ state: "todo", line: "No bars yet" });
    expect(statuses.record).toEqual({ state: "todo", line: "No takes yet" });
    expect(statuses.stems).toEqual({ state: "optional", line: "Optional" });
    expect(statuses.mix).toEqual({ state: "todo", line: "Needs a take" });
    expect(statuses.release).toEqual({ state: "todo", line: "Not mastered" });
  });

  it("marks writing partial below one verse and done at sixteen bars", () => {
    expect(deriveStepStatuses({ ...EMPTY, filled_bars: 12 }).write).toEqual({
      state: "partial",
      line: "12 of 16 bars",
    });
    expect(deriveStepStatuses({ ...EMPTY, filled_bars: 16 }).write).toEqual({
      state: "done",
      line: "16 bars",
    });
    expect(deriveStepStatuses({ ...EMPTY, filled_bars: 1 }).write.line).toBe("1 of 16 bars");
  });

  it("marks recording partial while takes exist without a main one", () => {
    expect(deriveStepStatuses({ ...WITH_BEAT, take_count: 1 }).record).toEqual({
      state: "partial",
      line: "1 take, no main yet",
    });
    expect(deriveStepStatuses({ ...WITH_BEAT, take_count: 3 }).record.line).toBe(
      "3 takes, no main yet",
    );
    expect(deriveStepStatuses(RECORDED).record).toEqual({ state: "done", line: "Main take kept" });
  });

  it("trusts the main-take milestone while the take list is unknown", () => {
    expect(deriveStepStatuses({ ...RECORDED, take_count: null }).record.state).toBe("done");
    expect(deriveStepStatuses({ ...WITH_BEAT, take_count: null }).record.state).toBe("todo");
  });

  it("shows a running split as working and a ready one as done", () => {
    expect(deriveStepStatuses({ ...EMPTY, split: "working" }).stems).toEqual({
      state: "working",
      line: "Splitting",
    });
    expect(deriveStepStatuses({ ...EMPTY, split: "ready", stem_count: 4 }).stems).toEqual({
      state: "done",
      line: "4 stems",
    });
  });

  it("follows the mix and master milestones, and a finished song releases", () => {
    expect(deriveStepStatuses(RECORDED).mix).toEqual({ state: "todo", line: "Ready to mix" });
    expect(deriveStepStatuses(MIXED).mix).toEqual({ state: "done", line: "Mixed" });
    expect(deriveStepStatuses(MASTERED).release).toEqual({ state: "done", line: "Mastered" });
    expect(deriveStepStatuses({ ...MIXED, finished: true }).release).toEqual({
      state: "done",
      line: "Finished",
    });
  });

  it("says Release is ready once mixed, and spins while a master renders", () => {
    expect(deriveStepStatuses(RECORDED).release).toEqual({ state: "todo", line: "Not mastered" });
    expect(deriveStepStatuses(MIXED).release).toEqual({ state: "todo", line: "Ready to master" });
    expect(deriveStepStatuses({ ...MASTERED, mastering: true, finished: true }).release).toEqual({
      state: "working",
      line: "Mastering",
    });
  });
});

describe("masterProgress", () => {
  it("is working while any master renders, ready with one done, none otherwise", () => {
    expect(masterProgress([])).toBe("none");
    expect(masterProgress([{ status: "failed" }])).toBe("none");
    expect(masterProgress([{ status: "ready" }, { status: "failed" }])).toBe("ready");
    expect(masterProgress([{ status: "running" }, { status: "ready" }])).toBe("working");
    expect(masterProgress([{ status: "queued" }])).toBe("working");
  });
});

describe("progressInput", () => {
  const song = {
    brief: { theme: null, story: null, notes: null },
    beat: null,
    milestones: { has_main_take: false, has_mix: true, has_master: false },
    status: "mixing" as const,
  };
  const draft: Draft = { sections: [] };
  const none = { progress: "none" as const, stem_count: 0 };

  it("counts a ready master before the song's milestone catches up", () => {
    expect(progressInput(song, draft, [], none, "unknown", "ready")).toMatchObject({
      has_master: true,
      mastering: false,
    });
    expect(progressInput(song, draft, [], none, "unknown", "working")).toMatchObject({
      has_master: false,
      mastering: true,
    });
  });
});

describe("progressInput takes", () => {
  const song = {
    brief: { theme: null, story: null, notes: null },
    beat: null,
    milestones: { has_main_take: true, has_mix: false, has_master: false },
    status: "recording" as const,
  };
  const settlingOf = (takes: Parameters<typeof progressInput>[2]) =>
    progressInput(
      song,
      { sections: [] },
      takes,
      { progress: "none", stem_count: 0 },
      "none",
      "none",
    ).takes_settling;

  it("settles while any take is processing or being analysed, never while the list is unknown", () => {
    const analysed = { role: "main", status: "ready", analysis_status: "ready" } as const;
    expect(settlingOf(null)).toBe(false);
    expect(settlingOf([analysed])).toBe(false);
    expect(
      settlingOf([analysed, { role: "adlib", status: "ready", analysis_status: "running" }]),
    ).toBe(true);
  });
});

describe("mixSetup", () => {
  it("tells no mix from one not read yet, and a create under way wins", () => {
    expect(mixSetup(undefined, false)).toBe("unknown");
    expect(mixSetup(null, false)).toBe("none");
    expect(mixSetup({ id: "m" }, false)).toBe("created");
    expect(mixSetup(null, true)).toBe("creating");
  });
});

describe("decideNextAction", () => {
  it("row 1: a song with no brief and no bars asks for the brief from any step", () => {
    expect(decideNextAction(EMPTY, "mix")).toMatchObject({
      row: "1",
      label: "Write the brief",
      target: { kind: "brief" },
    });
  });

  it("skips the brief once bars exist", () => {
    expect(decideNextAction({ ...EMPTY, filled_bars: 3 }, "write").row).toBe("2b");
  });

  it("row 2: short lyrics send the artist to Write, and on Write open the co-writer", () => {
    const short = { ...WITH_BEAT, filled_bars: 15 };
    expect(decideNextAction(short, "record")).toMatchObject({
      row: "2",
      label: "Next: Write",
      target: { kind: "step", step: "write" },
    });
    expect(decideNextAction(short, null).row).toBe("2");
    expect(decideNextAction(short, "write")).toMatchObject({
      row: "2b",
      label: "Write with the co-writer",
      target: { kind: "cowriter" },
    });
  });

  it("row 3: a song without a beat goes to Beat, and on Beat picks one", () => {
    expect(decideNextAction(WRITTEN, "write")).toMatchObject({
      row: "3",
      label: "Next: Beat",
      target: { kind: "step", step: "beat" },
    });
    expect(decideNextAction(WRITTEN, "beat")).toMatchObject({ row: "3b", label: "Pick a beat" });
  });

  it("never blocks writing or recording without a beat", () => {
    const short = { ...WRITTEN, filled_bars: 4 };
    expect(decideNextAction(short, "write").row).toBe("2b");
    expect(decideNextAction(short, "record").row).toBe("3");
    expect(decideNextAction({ ...WRITTEN, has_main_take: true }, "record").row).toBe("5");
  });

  it("row 4: no main take goes to Record, and on Record starts a take", () => {
    expect(decideNextAction(WITH_BEAT, "write")).toMatchObject({
      row: "4",
      target: { kind: "step", step: "record" },
    });
    expect(decideNextAction(WITH_BEAT, "record")).toMatchObject({
      row: "4b",
      label: "Record a take",
      target: { kind: "record_take" },
    });
  });

  it("row 5: no mix goes to Mix, and on Mix renders it", () => {
    expect(decideNextAction(RECORDED, "record")).toMatchObject({
      row: "5",
      target: { kind: "step", step: "mix" },
    });
    expect(decideNextAction(RECORDED, "mix")).toMatchObject({
      row: "5b",
      target: { kind: "focus_page" },
    });
  });

  it("row 5a: on Mix before a mix exists, creates it", () => {
    const unmixed = { ...RECORDED, mix_setup: "none" as const };
    expect(decideNextAction(unmixed, "mix")).toMatchObject({
      row: "5a",
      label: "Create the mix",
      target: { kind: "focus_page" },
    });
    expect(decideNextAction({ ...unmixed, mix_setup: "created" }, "mix").row).toBe("5b");
    expect(decideNextAction(unmixed, "record").row).toBe("5");
  });

  it("row 5a: waits while the takes are analysed or the mix is on its way", () => {
    const unmixed = { ...RECORDED, mix_setup: "none" as const };
    expect(decideNextAction({ ...unmixed, takes_settling: true }, "mix")).toMatchObject({
      row: "5a",
      label: "Analysing your takes",
      target: { kind: "wait" },
    });
    expect(
      decideNextAction({ ...unmixed, takes_settling: true, mix_setup: "creating" }, "mix"),
    ).toMatchObject({ row: "5a", label: "Creating the mix", target: { kind: "wait" } });
  });

  it("sends an artist on Mix without a main take to Record", () => {
    expect(decideNextAction({ ...WITH_BEAT, mix_setup: "none" }, "mix")).toMatchObject({
      row: "4",
      label: "Next: Record",
      target: { kind: "step", step: "record" },
    });
  });

  it("keeps rendering on offer while takes settle once the mix exists", () => {
    expect(
      decideNextAction({ ...RECORDED, takes_settling: true, mix_setup: "created" }, "mix").row,
    ).toBe("5b");
  });

  it("row 6: no master goes to Release, where the Next button masters the song", () => {
    expect(decideNextAction(MIXED, "write")).toMatchObject({
      row: "6",
      label: "Next: Master",
      target: { kind: "step", step: "release" },
    });
    expect(decideNextAction(MIXED, "mix")).toMatchObject({
      row: "6",
      target: { kind: "step", step: "release" },
    });
    expect(decideNextAction(MIXED, "release")).toMatchObject({
      row: "6b",
      label: "Master the song",
      target: { kind: "focus_page" },
    });
  });

  it("rows 7 and 8: a mastered song is marked finished, then listened to", () => {
    expect(decideNextAction(MASTERED, "mix")).toMatchObject({
      row: "7",
      target: { kind: "finish" },
    });
    expect(decideNextAction({ ...MASTERED, finished: true }, "write")).toMatchObject({
      row: "8",
      target: { kind: "step", step: "release" },
    });
  });

  it("never offers stems, which stay optional", () => {
    const working = { ...WITH_BEAT, split: "working" as const };
    expect(decideNextAction(working, "stems").target).toEqual({ kind: "step", step: "record" });
  });

  it("gives every row a short label for the phone", () => {
    for (const input of [EMPTY, WRITTEN, WITH_BEAT, RECORDED, MIXED, MASTERED]) {
      expect(decideNextAction(input, "write").short.length).toBeGreaterThan(0);
    }
  });
});

describe("hasMainTake", () => {
  it("trusts the song's milestone until the take list loads", () => {
    expect(hasMainTake(true, null)).toBe(true);
    expect(hasMainTake(false, null)).toBe(false);
  });

  it("counts a main take that didn't fail once the list is there, even still processing", () => {
    expect(hasMainTake(false, [{ role: "main", status: "processing" }])).toBe(true);
    expect(hasMainTake(true, [{ role: "main", status: "failed" }])).toBe(false);
    expect(hasMainTake(false, [{ role: "double", status: "ready" }])).toBe(false);
  });
});
