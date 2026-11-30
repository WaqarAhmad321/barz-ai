import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chatMessagePage, suggestionPage, suggestion as suggestionSchema } from "@barz/shared";
import { Types } from "mongoose";
import { expectProblem, signUpAndSignIn, type AuthTestApp } from "./auth.harness.js";
import {
  buildAiTestApp,
  eventNames,
  lastEvent,
  parseEvents,
  sendChat,
  songWithDraft,
} from "./ai.harness.js";
import { newArtist } from "./songs.harness.js";

// Chat allows 12 messages a minute; 6 s apart stays under it.
const CHAT_LIMIT_SPACING_MS = 6_000;

let ctx: AuthTestApp;

beforeAll(async () => {
  ctx = await buildAiTestApp();
});

afterAll(async () => {
  await ctx.close();
});

describe("J-AI-01 chat streams a reply", () => {
  it("streams start, deltas and done, then lists both messages newest first", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const sent = await sendChat(artist, song.id, { text: "Is the second bar landing?" });
    expect(sent.status).toBe(200);
    expect(sent.headers["content-type"]).toContain("text/event-stream");
    expect(sent.headers["cache-control"]).toContain("no-cache");
    const events = parseEvents(sent.text);
    const names = eventNames(events);
    expect(names[0]).toBe("start");
    expect(names).toContain("delta");
    expect(names.at(-1)).toBe("done");
    expect(events.map((event) => event.id)).toEqual(events.map((_, index) => index));
    const done = lastEvent(events);
    if (done.event !== "done") throw new Error("expected done");
    expect(done.data.assistant_message.status).toBe("complete");
    expect(done.data.assistant_message.text).toContain("Stub co-writer reply");
    expect(done.data.budget.used_pct).toBeGreaterThanOrEqual(0);

    const history = await artist.browser.get(`/songs/${song.id}/chat/messages`);
    expect(history.status).toBe(200);
    const page = chatMessagePage.parse(history.body);
    expect(page.items.map((message) => message.role)).toEqual(["assistant", "user"]);
    expect(page.items[1]?.text).toBe("Is the second bar landing?");
  });

  it("answers 401, 403 and 404 before any stream opens", async () => {
    const owner = await newArtist(ctx);
    const song = await songWithDraft(owner);
    const anonymous = await ctx.agent().postText(`/songs/${song.id}/chat/messages`, { text: "hi" });
    expect(anonymous.status).toBe(401);

    const unverified = await signUpAndSignIn(ctx, `unverified-${song.id}@example.com`);
    const blocked = await unverified.post(`/songs/${song.id}/chat/messages`, { text: "hi" });
    expectProblem(blocked, 403, "email_not_verified");

    const other = await newArtist(ctx);
    expectProblem(
      await other.browser.post(`/songs/${song.id}/chat/messages`, { text: "hi" }),
      404,
      "not_found",
    );
    expectProblem(await other.browser.get(`/songs/${song.id}/chat/messages`), 404, "not_found");
    expectProblem(
      await owner.browser.post(`/songs/${song.id}/chat/messages`, { text: "" }),
      400,
      "validation_failed",
    );
  });
});

describe("J-AI-02 proposals become suggestions", () => {
  it("stores a proposed hook as a pending suggestion with rhyme checks", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const sent = await sendChat(artist, song.id, { text: "Give me hook ideas [[tool]]" });
    const events = parseEvents(sent.text);
    const names = eventNames(events);
    expect(names).toContain("drafting");
    expect(names).toContain("suggestion");
    expect(names.at(-1)).toBe("done");
    const proposal = events.find((event) => event.event === "suggestion");
    if (proposal?.event !== "suggestion") throw new Error("expected a suggestion");
    expect(proposal.data.suggestion).toMatchObject({
      kind: "hook",
      source: "chat",
      status: "pending",
    });
    expect(proposal.data.suggestion.directions[0]?.checks).not.toBeNull();

    const done = lastEvent(events);
    if (done.event !== "done") throw new Error("expected done");
    expect(done.data.assistant_message.suggestion_ids).toEqual([proposal.data.suggestion.id]);
    const fetched = await artist.browser.get(
      `/songs/${song.id}/suggestions/${proposal.data.suggestion.id}`,
    );
    expect(suggestionSchema.parse(fetched.body).chat_message_id).toBe(
      done.data.assistant_message.id,
    );
  });
});

describe("J-AI-04, J-AI-14 failures, refusals and retry", () => {
  it("ends a refused turn with an error event and won't retry it", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const events = parseEvents(
      (await sendChat(artist, song.id, { text: "[[fail:refusal]]" })).text,
    );
    const last = lastEvent(events);
    if (last.event !== "error") throw new Error("expected error");
    expect(last.data.code).toBe("ai_refused");
    expect(last.data.assistant_message?.status).toBe("refused");
    const retry = await artist.browser.post(`/songs/${song.id}/chat/retry`, {
      message_id: last.data.assistant_message?.id,
    });
    expectProblem(retry, 409, "not_retryable");
  });

  it("marks an overloaded reply failed, then retries it into a new reply", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const first = parseEvents(
      (await sendChat(artist, song.id, { text: "Hook please [[fail:overload]]" })).text,
    );
    const failed = lastEvent(first);
    if (failed.event !== "error") throw new Error("expected error");
    expect(failed.data.code).toBe("ai_unavailable");
    expect(failed.data.assistant_message?.status).toBe("failed");

    const older = await sendChat(artist, song.id, { text: "Second message" });
    expect(older.status).toBe(200);
    const notLatest = await artist.browser.post(`/songs/${song.id}/chat/retry`, {
      message_id: failed.data.assistant_message?.id,
    });
    expectProblem(notLatest, 409, "not_latest_message");

    const latest = lastEvent(parseEvents(older.text));
    if (latest.event !== "done") throw new Error("expected done");
    const retried = await artist.browser.postText(`/songs/${song.id}/chat/retry`, {
      message_id: latest.data.assistant_message.id,
    });
    expect(retried.status).toBe(200);
    const events = parseEvents(String(retried.body));
    const done = lastEvent(events);
    if (done.event !== "done") throw new Error("expected done");
    expect(done.data.assistant_message.id).not.toBe(latest.data.assistant_message.id);

    const page = chatMessagePage.parse(
      (await artist.browser.get(`/songs/${song.id}/chat/messages`)).body,
    );
    const ids = page.items.map((message) => message.id);
    expect(ids).toContain(done.data.assistant_message.id);
    expect(ids).not.toContain(latest.data.assistant_message.id);
  });
});

describe("J-AI-03, J-AI-23 one reply per song, stop and clear", () => {
  it("refuses a second reply while one streams, and takes over a stale one", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    const messages = ctx.db.collection("chat_messages");
    const now = ctx.fakes.clock.now();
    const running = await messages.insertOne({
      owner_id: new Types.ObjectId(artist.id),
      song_id: new Types.ObjectId(song.id),
      role: "assistant",
      text: "",
      status: "streaming",
      excluded: false,
      suggestion_ids: [],
      heartbeat_at: now,
      created_at: now,
      updated_at: now,
    });
    expectProblem(
      await artist.browser.post(`/songs/${song.id}/chat/messages`, { text: "hi" }),
      409,
      "generation_in_progress",
    );
    expectProblem(
      await artist.browser.delete(`/songs/${song.id}/chat/messages`),
      409,
      "generation_in_progress",
    );

    ctx.fakes.clock.advance(60_000);
    const sent = await sendChat(artist, song.id, { text: "hi again" });
    expect(lastEvent(parseEvents(sent.text)).event).toBe("done");
    const stale = await messages.findOne({ _id: running.insertedId });
    expect(stale?.status).toBe("interrupted");
  });

  it("stops with nothing running, and clears the conversation but keeps suggestions", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    expect((await artist.browser.post(`/songs/${song.id}/chat/stop`)).status).toBe(204);
    await sendChat(artist, song.id, { text: "Hook ideas [[tool]]" });
    expect((await artist.browser.delete(`/songs/${song.id}/chat/messages`)).status).toBe(204);
    const page = chatMessagePage.parse(
      (await artist.browser.get(`/songs/${song.id}/chat/messages`)).body,
    );
    expect(page.items).toEqual([]);
    const kept = await artist.browser.get(`/songs/${song.id}/suggestions`);
    expect(suggestionPage.parse(kept.body).items).toHaveLength(1);
  });
});

describe("J-AI-06 long conversations keep a rolling summary", () => {
  it("queues a summary past 40 messages and sends it on later turns", async () => {
    const artist = await newArtist(ctx);
    const song = await songWithDraft(artist);
    for (let turn = 0; turn < 21; turn += 1) {
      ctx.fakes.clock.advance(CHAT_LIMIT_SPACING_MS);
      const sent = await sendChat(artist, song.id, {
        text: `Turn ${String(turn)}: the title is Jeet Pe`,
      });
      expect(lastEvent(parseEvents(sent.text)).event).toBe("done");
    }
    await ctx.core.jobs.runUntilIdle();
    const summaries = await ctx.db
      .collection("chat_messages")
      .countDocuments({ song_id: new Types.ObjectId(song.id), role: "summary" });
    expect(summaries).toBe(1);

    const next = parseEvents(
      (await sendChat(artist, song.id, { text: "What did we decide?" })).text,
    );
    expect(
      next.some((event) => event.event === "notice" && event.data.code === "summary_used"),
    ).toBe(true);
    const page = chatMessagePage.parse(
      (await artist.browser.get(`/songs/${song.id}/chat/messages?limit=100`)).body,
    );
    expect(page.items).toHaveLength(44);
  });
});
