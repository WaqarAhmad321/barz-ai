import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  dashboardSummary,
  idea as ideaContract,
  ideaPage,
  ideaSongStarted,
  songPage,
  IDEAS_PER_USER_MAX,
  type Idea,
} from "@barz/shared";
import { ideasModule } from "../../src/modules/ideas/index.js";
import {
  errorsOf,
  expectProblem,
  signUpAndSignIn,
  type ApiResponse,
  type AuthTestApp,
} from "./auth.harness.js";
import { buildSongsTestApp, newArtist, songOf, type Artist } from "./songs.harness.js";

let ctx: AuthTestApp;
let other: Artist;

beforeAll(async () => {
  ctx = await buildSongsTestApp();
  other = await newArtist(ctx);
});

afterAll(async () => {
  await ctx.close();
});

async function saveIdea(artist: Artist, body: object): Promise<Idea> {
  const response = await artist.browser.post("/ideas", body);
  expect(response.status).toBe(201);
  return ideaContract.parse(response.body);
}

const pageOf = (response: ApiResponse) => {
  expect(response.status).toBe(200);
  return ideaPage.parse(response.body);
};

const startedOf = (response: ApiResponse) => ideaSongStarted.parse(response.body);

const ideasOf = (artist: Artist, query = "") => artist.browser.get(`/ideas${query}`);

describe("J-IDEA-01 create, list, delete", () => {
  it("saves, lists newest first with gap-free paging, and deletes", async () => {
    const artist = await newArtist(ctx);
    const first = await saveIdea(artist, { text: "  first note  " });
    ctx.fakes.clock.advance(1000);
    const second = await saveIdea(artist, {
      text: "second\nnote",
      links: ["https://example.com/ref"],
    });
    // The next three share a timestamp, so they order by id.
    await saveIdea(artist, { text: "third note" });
    const fourth = await saveIdea(artist, { text: "third note" });
    expect(first).toMatchObject({
      text: "first note",
      links: [],
      source: "web",
      song_id: null,
    });
    expect(second.links).toEqual(["https://example.com/ref"]);

    const created = await artist.browser.post("/ideas", { text: "located" });
    expect(created.headers.location).toMatch(/\/ideas\/[0-9a-f]{24}$/);

    const all = pageOf(await ideasOf(artist));
    expect(all.total).toBe(5);
    expect(all.next_cursor).toBeNull();
    expect(all.items.slice(0, 2).map((item) => item.id)).toEqual([
      ideaContract.parse(created.body).id,
      fourth.id,
    ]);

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 5; guard += 1) {
      const page = pageOf(
        await ideasOf(artist, `?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`),
      );
      expect(page.total).toBe(5);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.next_cursor;
      if (cursor === null) break;
    }
    expect(seen).toEqual(all.items.map((item) => item.id));
    expect(new Set(seen).size).toBe(5);
    expect(seen.slice(-2)).toEqual([second.id, first.id]);

    expect((await artist.browser.delete(`/ideas/${second.id}`)).status).toBe(204);
    const after = pageOf(await ideasOf(artist));
    expect(after.total).toBe(4);
    expect(after.items.map((item) => item.id)).not.toContain(second.id);
    expectProblem(await artist.browser.delete(`/ideas/${second.id}`), 404, "not_found");
  });

  it("refuses anonymous, unverified and malformed requests", async () => {
    expectProblem(await ctx.agent().get("/ideas"), 401, "unauthenticated");
    expectProblem(await ctx.agent().post("/ideas", { text: "x" }), 401, "unauthenticated");
    const unverified = await signUpAndSignIn(ctx, "idea-unverified@example.com");
    expectProblem(await unverified.post("/ideas", { text: "x" }), 403, "email_not_verified");

    const artist = await newArtist(ctx);
    const bad = async (body: object, field: string) => {
      const response = await artist.browser.post("/ideas", body);
      expectProblem(response, 400, "validation_failed");
      expect(Object.keys(errorsOf(response))).toContain(field);
    };
    await bad({ text: "" }, "text");
    await bad({ text: "   " }, "text");
    await bad({ text: "a".repeat(2001) }, "text");
    await bad(
      { text: "ok", links: Array.from({ length: 6 }, () => "https://a.example/x") },
      "links",
    );
    await bad({ text: "ok", links: ["http://insecure.example/"] }, "links.0");
    await bad({ text: "ok", links: ["not a link"] }, "links.0");
    await bad({ text: "ok", links: [`https://a.example/${"a".repeat(2048)}`] }, "links.0");
    await bad({ text: "ok", extra: true }, "_root");
    expect((await artist.browser.post("/ideas", { text: "a".repeat(2000) })).status).toBe(201);

    expectProblem(await ideasOf(artist, "?limit=101"), 400, "validation_failed");
    expectProblem(await ideasOf(artist, "?cursor=not!valid"), 400, "validation_failed");
    expectProblem(await ideasOf(artist, "?cursor=YWJj"), 400, "validation_failed");
    expectProblem(await artist.browser.patch("/ideas", {}), 405, "method_not_allowed");
    expectProblem(await artist.browser.delete("/ideas/nope"), 404, "not_found");
  });

  it("answers 409 for the 501st idea", async () => {
    const artist = await newArtist(ctx);
    const ideas = ideasModule(ctx.core);
    for (let index = 0; index < IDEAS_PER_USER_MAX; index += 1) {
      await ideas.createIdea(artist.id, {
        text: `idea ${String(index)}`,
        links: [],
        source: "web",
      });
    }
    expectProblem(
      await artist.browser.post("/ideas", { text: "one more" }),
      409,
      "idea_limit_reached",
    );
    expect(pageOf(await ideasOf(artist)).total).toBe(IDEAS_PER_USER_MAX);
  });

  it("limits idea writes to 60 an hour", async () => {
    const artist = await newArtist(ctx);
    for (let index = 0; index < 60; index += 1) {
      expect((await artist.browser.post("/ideas", { text: `n${String(index)}` })).status).toBe(201);
    }
    const limited = await artist.browser.post("/ideas", { text: "too many" });
    expectProblem(limited, 429, "rate_limited");
    expect(limited.headers["retry-after"]).toBeDefined();
    ctx.fakes.clock.advance(60 * 60 * 1000 + 1000);
  });
});

describe("J-IDEA-02 object access", () => {
  it("keeps one artist's ideas from another", async () => {
    const artist = await newArtist(ctx);
    const mine = await saveIdea(artist, { text: "private note" });
    expect(pageOf(await ideasOf(other)).items.map((item) => item.id)).not.toContain(mine.id);
    expectProblem(await other.browser.delete(`/ideas/${mine.id}`), 404, "not_found");
    expect(pageOf(await ideasOf(artist)).items.map((item) => item.id)).toContain(mine.id);

    const songsBefore = songPage.parse((await other.browser.get("/songs")).body);
    expectProblem(await other.browser.post(`/ideas/${mine.id}/song`), 404, "not_found");
    const songsAfter = songPage.parse((await other.browser.get("/songs")).body);
    expect(songsAfter.items).toHaveLength(songsBefore.items.length);
    expect(
      pageOf(await ideasOf(artist)).items.find((item) => item.id === mine.id)?.song_id,
    ).toBeNull();
  });
});

describe("J-IDEA-03 start a song", () => {
  it("creates one song with the title and notes and refuses a second", async () => {
    const artist = await newArtist(ctx);
    const text = "Karachi raat ka flow\nsecond line of the note";
    const note = await saveIdea(artist, { text });
    const started = await artist.browser.post(`/ideas/${note.id}/song`);
    expect(started.status).toBe(201);
    const { song_id } = startedOf(started);
    expect(started.headers.location).toMatch(new RegExp(`/songs/${song_id}$`));

    const song = songOf(await artist.browser.get(`/songs/${song_id}`));
    expect(song.title).toBe("Karachi raat ka flow");
    expect(song.brief.notes).toBe(text);
    expect(pageOf(await ideasOf(artist)).items[0]?.song_id).toBe(song_id);

    const again = await artist.browser.post(`/ideas/${note.id}/song`);
    expectProblem(again, 409, "idea_already_used");
    expect(startedOf(again).song_id).toBe(song_id);

    expect((await artist.browser.delete(`/songs/${song_id}`)).status).toBe(204);
    const fresh = await artist.browser.post(`/ideas/${note.id}/song`);
    expect(fresh.status).toBe(201);
    expect(startedOf(fresh).song_id).not.toBe(song_id);

    expect((await artist.browser.delete(`/ideas/${note.id}`)).status).toBe(204);
    expect((await artist.browser.get(`/songs/${startedOf(fresh).song_id}`)).status).toBe(200);
  });

  it("makes one song when two taps arrive together", async () => {
    const artist = await newArtist(ctx);
    const note = await saveIdea(artist, { text: "double tap" });
    const results = await Promise.all([
      artist.browser.post(`/ideas/${note.id}/song`),
      artist.browser.post(`/ideas/${note.id}/song`),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    const loser = results.find((response) => response.status === 409);
    if (loser === undefined) throw new Error("expected one 409");
    expectProblem(loser, 409, "idea_already_used");
    const songs = songPage.parse((await artist.browser.get("/songs")).body);
    expect(songs.items).toHaveLength(1);
    expect(pageOf(await ideasOf(artist)).items[0]?.song_id).toBe(songs.items[0]?.id);
  });

  it("cuts the title at 120 characters", async () => {
    const artist = await newArtist(ctx);
    const note = await saveIdea(artist, { text: `\n${"x".repeat(300)}` });
    const started = await artist.browser.post(`/ideas/${note.id}/song`);
    const song = songOf(await artist.browser.get(`/songs/${startedOf(started).song_id}`));
    expect(song.title).toBe("x".repeat(120));
  });
});

describe("J-IDEA-04 account deletion and the dashboard", () => {
  it("deleteAllForUser removes one artist's ideas only", async () => {
    const artist = await newArtist(ctx);
    await saveIdea(artist, { text: "mine" });
    await saveIdea(other, { text: "theirs" });
    await ideasModule(ctx.core).deleteAllForUser(artist.id);
    await ideasModule(ctx.core).deleteAllForUser(artist.id);
    expect(pageOf(await ideasOf(artist)).total).toBe(0);
    expect(pageOf(await ideasOf(other)).total).toBeGreaterThan(0);
  });

  it("shows the newest three on the dashboard, cut to 120 characters", async () => {
    const artist = await newArtist(ctx);
    const empty = dashboardSummary.parse((await artist.browser.get("/dashboard")).body);
    expect(empty.ideas).toEqual({ count: 0, recent: [] });
    for (const text of ["one", "two", "three", "y".repeat(500)]) {
      await saveIdea(artist, { text });
      ctx.fakes.clock.advance(1000);
    }
    const { ideas } = dashboardSummary.parse((await artist.browser.get("/dashboard")).body);
    expect(ideas?.count).toBe(4);
    expect(ideas?.recent.map((item) => item.text)).toEqual(["y".repeat(120), "three", "two"]);
    expect(ideas?.recent[0]).toMatchObject({ source: "web" });
  });
});

describe("J-IDEA-05 from WhatsApp", () => {
  it("lists an idea saved through the service with source whatsapp", async () => {
    const artist = await newArtist(ctx);
    await ideasModule(ctx.core).createIdea(artist.id, {
      text: "from the pocket https://example.com/a",
      links: ["https://example.com/a"],
      source: "whatsapp",
    });
    const [item] = pageOf(await ideasOf(artist)).items;
    expect(item).toMatchObject({ source: "whatsapp", links: ["https://example.com/a"] });
  });
});
