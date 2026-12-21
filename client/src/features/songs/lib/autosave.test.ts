import type { Draft, ProblemCode } from "@barz/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api/api-error";
import { AutosaveController, type Clock, type DeviceCopy } from "./autosave";

function draft(...texts: string[]): Draft {
  return {
    sections: [
      {
        id: "sec-0001",
        type: "verse",
        label: "",
        bars: texts.map((text, index) => ({ id: `bar-000${String(index)}`, text })),
      },
    ],
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

class FakeClock implements Clock {
  time = 0;
  private timers = new Map<number, { at: number; handler: () => void }>();
  private next = 1;

  now(): number {
    return this.time;
  }

  setTimeout(handler: () => void, ms: number): number {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, handler });
    return id;
  }

  clearTimeout(id: number): void {
    this.timers.delete(id);
  }

  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= end)
        .sort(([, a], [, b]) => a.at - b.at)[0];
      if (due === undefined) {
        break;
      }
      const [id, timer] = due;
      this.timers.delete(id);
      this.time = timer.at;
      timer.handler();
      await Promise.resolve();
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    this.time = end;
  }
}

type SaveFn = (
  baseRevision: number,
  sent: Draft,
) => Promise<{ revision: number; draft_updated_at: string }>;

const savedAt = (base: number) =>
  Promise.resolve({ revision: base + 1, draft_updated_at: new Date().toISOString() });

function setup(save = vi.fn<SaveFn>(savedAt)) {
  const clock = new FakeClock();
  let editor = draft("first");
  const copies: (DeviceCopy | null)[] = [];
  const replaced: Draft[] = [];
  let online = true;
  const controller = new AutosaveController({
    initial: { draft: editor, revision: 1, saved_at: null },
    replaceDraft: (merged) => {
      editor = merged;
      replaced.push(merged);
    },
    save,
    writeCopy: (copy) => copies.push(copy),
    isOnline: () => online,
    clock,
  });
  return {
    clock,
    controller,
    save,
    copies,
    replaced,
    type: (next: Draft) => {
      editor = next;
      controller.update(next);
    },
    goOffline: () => {
      online = false;
    },
    editor: () => editor,
  };
}

function httpError(status: number, code: ProblemCode, problem: object = {}) {
  return new ApiError({
    kind: "http",
    status,
    title: "Problem",
    detail: "Problem",
    code,
    problem: {
      type: `urn:barz:problem:${code}`,
      title: "Problem",
      status,
      detail: "Problem",
      code,
      request_id: "req",
      ...problem,
    },
  });
}

describe("AutosaveController", () => {
  it("saves one second after the last change, at most every five seconds while typing", async () => {
    const t = setup();
    t.type(draft("a"));
    await t.clock.advance(900);
    t.type(draft("ab"));
    await t.clock.advance(900);
    expect(t.save).not.toHaveBeenCalled();
    for (let i = 0; i < 4; i += 1) {
      t.type(draft(`abc${String(i)}`));
      await t.clock.advance(900);
    }
    expect(t.save).toHaveBeenCalledTimes(1);
    expect(t.save).toHaveBeenLastCalledWith(1, draft("abc3"));
    await t.clock.advance(1000);
    expect(t.save).toHaveBeenCalledTimes(1);
    expect(t.controller.getSnapshot()).toMatchObject({ kind: "saved", revision: 2 });
  });

  it("keeps one save in flight and sends the latest draft next", async () => {
    let release: (() => void) | null = null;
    const save = vi.fn<SaveFn>(
      (base: number) =>
        new Promise<{ revision: number; draft_updated_at: string }>((resolve) => {
          release = () => {
            resolve({ revision: base + 1, draft_updated_at: new Date().toISOString() });
          };
        }),
    );
    const t = setup(save);
    t.type(draft("one"));
    await t.clock.advance(1000);
    expect(save).toHaveBeenCalledTimes(1);
    t.type(draft("one two"));
    await t.clock.advance(2000);
    expect(save).toHaveBeenCalledTimes(1);
    (release as (() => void) | null)?.();
    await settle();
    await t.clock.advance(1100);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[1]).toEqual(draft("one two"));
  });

  it("flush resolves once everything typed is saved", async () => {
    const t = setup();
    t.type(draft("flush me"));
    await expect(t.controller.flush()).resolves.toEqual({ revision: 2 });
    expect(t.save).toHaveBeenCalledWith(1, draft("flush me"));
  });

  it("merges three ways on a conflict and saves the merge on the new revision", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(
        httpError(409, "revision_conflict", {
          current: {
            revision: 5,
            draft: draft("first", "from another tab"),
            draft_updated_at: null,
          },
        }),
      )
      .mockImplementation((base: number) =>
        Promise.resolve({ revision: base + 1, draft_updated_at: new Date().toISOString() }),
      );
    const t = setup(save);
    t.type(draft("first edited"));
    await t.controller.flush();
    expect(t.editor()).toEqual(draft("first edited", "from another tab"));
    expect(save).toHaveBeenLastCalledWith(5, draft("first edited", "from another tab"));
    expect(t.controller.getSnapshot()).toMatchObject({ merged: true, revision: 6 });
  });

  it("adopts a retried save that already landed without marking a merge", async () => {
    const save = vi.fn().mockRejectedValueOnce(
      httpError(409, "revision_conflict", {
        current: { revision: 2, draft: draft("landed"), draft_updated_at: null },
      }),
    );
    const t = setup(save);
    t.type(draft("landed"));
    await t.controller.flush();
    expect(t.replaced).toEqual([]);
    expect(t.controller.getSnapshot()).toMatchObject({ merged: false, revision: 2 });
  });

  it("retries after 2, 5 and 10 seconds on server errors", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(httpError(503, "not_ready"))
      .mockRejectedValueOnce(httpError(503, "not_ready"))
      .mockImplementation((base: number) =>
        Promise.resolve({ revision: base + 1, draft_updated_at: new Date().toISOString() }),
      );
    const t = setup(save);
    t.type(draft("retry"));
    await t.clock.advance(1000);
    expect(t.controller.getSnapshot().kind).toBe("error");
    await t.clock.advance(2000);
    expect(save).toHaveBeenCalledTimes(2);
    await t.clock.advance(5000);
    expect(save).toHaveBeenCalledTimes(3);
    expect(t.controller.getSnapshot().kind).toBe("saved");
  });

  it("waits offline and keeps a device copy until the save lands", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({ kind: "network", status: 0, title: "Offline", detail: "Offline" }),
      )
      .mockImplementation((base: number) =>
        Promise.resolve({ revision: base + 1, draft_updated_at: new Date().toISOString() }),
      );
    const t = setup(save);
    t.goOffline();
    t.type(draft("written offline"));
    await t.clock.advance(1000);
    expect(t.controller.getSnapshot().kind).toBe("offline");
    expect(t.copies.at(-1)).toMatchObject({
      base_revision: 1,
      local_draft: draft("written offline"),
    });
    await t.clock.advance(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    t.controller.onlineAgain();
    await t.clock.advance(10);
    expect(t.controller.getSnapshot().kind).toBe("saved");
    expect(t.copies.at(-1)).toBeNull();
  });

  it("keeps a draft that breaks a limit local and says why", async () => {
    const save = vi.fn().mockRejectedValue(
      new ApiError({
        kind: "http",
        status: 400,
        title: "Invalid",
        detail: "Invalid",
        code: "validation_failed",
        fieldErrors: { "draft.sections": ["A draft holds at most 400 bars."] },
      }),
    );
    const t = setup(save);
    t.type(draft("too big"));
    await expect(t.controller.flush()).rejects.toBeInstanceOf(ApiError);
    expect(t.controller.getSnapshot()).toMatchObject({ kind: "error" });
    expect(t.controller.getSnapshot().message).toContain("400 bars");
  });

  it("adopts a server draft as is when the editor holds only the blank starter verse", async () => {
    const empty: Draft = { sections: [] };
    const replaced: Draft[] = [];
    const save = vi.fn<SaveFn>(savedAt);
    const clock = new FakeClock();
    const controller = new AutosaveController({
      initial: { draft: empty, revision: 1, saved_at: null },
      replaceDraft: (merged) => replaced.push(merged),
      save,
      writeCopy: () => undefined,
      isOnline: () => true,
      clock,
    });
    controller.update({
      sections: [{ id: "starter", type: "verse", label: "", bars: [{ id: "b0", text: "" }] }],
    });
    const hook: Draft = {
      sections: [{ id: "hook", type: "hook", label: "", bars: [{ id: "h1", text: "Naam" }] }],
    };

    controller.adoptServer({ draft: hook, revision: 2 });
    await clock.advance(10_000);
    await settle();

    expect(replaced).toEqual([hook]);
    expect(controller.isDirty()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});
