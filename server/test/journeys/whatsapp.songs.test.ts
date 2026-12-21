import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DRAFT_BARS_MAX,
  DRAFT_BARS_PER_SECTION_MAX,
  draftState,
  ideaPage,
  POCKET_BARS_MAX,
  POCKET_CHOICE_TTL_MS,
  restoreResult,
  SONG_TITLE_MAX,
  songDetail,
  songPage,
  versionPage,
  type Draft,
} from "@barz/shared";
import { aiModule } from "../../src/modules/ai/index.js";
import { songsModule } from "../../src/modules/songs/index.js";
import { captureLogger } from "../support/fixtures.js";
import type { AuthTestApp } from "./auth.harness.js";
import { createSong, draftOf, saveDraft, type Artist } from "./songs.harness.js";
import { buildWhatsappTestApp, linkPhone, say, whatsappArtist } from "./whatsapp.harness.js";

const captured = captureLogger();
const NO_FIELDS = { text: null, title: null, song_query: null, bars: [], url: null };
const ORIGIN = "http://localhost:5173";
const ADDED_TAIL = "Undo chahiye to studio mein purana version restore karo.";
let ctx: AuthTestApp;
const sentTexts: string[] = [];

beforeAll(async () => {
  ctx = await buildWhatsappTestApp({ logger: captured.logger });
});

afterAll(async () => {
  await ctx.close();
});

async function linked(): Promise<{ artist: Artist; phone: string }> {
  const artist = await whatsappArtist(ctx);
  return { artist, phone: await linkPhone(ctx, artist) };
}

async function send(phone: string, text: string): Promise<string> {
  sentTexts.push(text);
  return (await say(ctx, phone, text)).reply ?? "";
}

function aiSays(answer: object): void {
  ctx.fakes.ai.answerNext("pocket_parse", { ...NO_FIELDS, ...answer });
}

async function songsOf(artist: Artist) {
  return songPage.parse((await artist.browser.get("/songs")).body).items;
}

async function draftOfSong(artist: Artist, songId: string) {
  return draftState.parse((await artist.browser.get(`/songs/${songId}/draft`)).body);
}

const textsOf = (draft: Draft) => draft.sections.map((s) => s.bars.map((bar) => bar.text));

describe("J-WA-06 AI intents", () => {
  it("starts a song with and without a title, cutting bars past 16", async () => {
    const { artist, phone } = await linked();
    aiSays({ intent: "new_song", title: "Shehar", bars: ["raat ki train", "khaali platform"] });
    const named = await send(
      phone,
      "naya gaana Shehar shuru karo: raat ki train / khaali platform",
    );
    const [song] = await songsOf(artist);
    expect(named).toBe(
      `Naya gaana 'Shehar' bana diya, 2 bars ke saath. Studio mein kholo: ${ORIGIN}/songs/${String(song?.id)}`,
    );
    expect(textsOf((await draftOfSong(artist, String(song?.id))).draft)).toEqual([
      ["raat ki train", "khaali platform"],
    ]);

    aiSays({ intent: "new_song" });
    expect(await send(phone, "ek naya gaana banao")).toContain(
      "Naya gaana 'Naya gaana' bana diya, 0 bars",
    );

    const many = Array.from({ length: POCKET_BARS_MAX + 1 }, (_, i) => `bar number ${String(i)}`);
    aiSays({ intent: "new_song", title: "Lamba", bars: many });
    expect(await send(phone, "Lamba naam ka gaana, ye bars")).toContain(
      `${String(POCKET_BARS_MAX)} bars ke saath. (Sirf pehle ${String(POCKET_BARS_MAX)} bars liye.)`,
    );
    const lamba = (await songsOf(artist)).find((item) => item.title === "Lamba");
    expect((await draftOfSong(artist, String(lamba?.id))).draft.sections[0]?.bars).toHaveLength(
      POCKET_BARS_MAX,
    );
  });

  it("cuts a long keyword title to the song limit", async () => {
    const { artist, phone } = await linked();
    expect(await send(phone, `new ${"t".repeat(SONG_TITLE_MAX + 10)}\nek bar`)).toContain(
      "1 bars ke saath",
    );
    const [song] = await songsOf(artist);
    expect(song?.title).toBe("t".repeat(SONG_TITLE_MAX));
  });

  it("adds bars as a new last section behind a before_import version that restores", async () => {
    const { artist, phone } = await linked();
    const song = await createSong(artist, { title: "Dhoop" });
    const old = draftOf(["sooraj sar pe"]);
    await saveDraft(artist, song.id, 0, old);

    aiSays({ intent: "add_to_song", song_query: "dhoop", bars: ["pasina mera saathi"] });
    expect(await send(phone, "Dhoop mein ye daal do: pasina mera saathi")).toBe(
      `'Dhoop' mein 1 bars add ho gaye. ${ADDED_TAIL}`,
    );
    const now = await draftOfSong(artist, song.id);
    expect(textsOf(now.draft)).toEqual([["sooraj sar pe"], ["pasina mera saathi"]]);
    expect(now.draft.sections[1]?.label).toBe("WhatsApp");

    const versions = versionPage.parse(
      (await artist.browser.get(`/songs/${song.id}/versions`)).body,
    );
    const before = versions.items.find((version) => version.reason === "before_import");
    expect(before).toBeDefined();
    const restored = restoreResult.parse(
      (
        await artist.browser.post(`/songs/${song.id}/versions/${String(before?.id)}/restore`, {
          base_revision: now.revision,
        })
      ).body,
    );
    expect(restored.draft).toEqual(old);
  });

  it("saves ideas, lists without an AI call, and answers help, beat links and other", async () => {
    const { artist, phone } = await linked();
    await createSong(artist, { title: "Pehla" });
    aiSays({ intent: "save_idea", text: "maa ke haath ki roti" });
    expect(await send(phone, "yaad rakhna: maa ke haath ki roti")).toContain("Idea save ho gaya");
    const ideas = ideaPage.parse((await artist.browser.get("/ideas")).body);
    expect(ideas.items[0]).toMatchObject({ text: "maa ke haath ki roti", source: "whatsapp" });

    const calls = ctx.fakes.ai.calls.length;
    expect(await send(phone, "list")).toContain("Tumhare gaane");
    expect(await send(phone, "ideas")).toContain("maa ke haath");
    expect(await send(phone, "help")).toContain("BARZ bot ye kar sakta hai");
    expect(ctx.fakes.ai.calls.length).toBe(calls);

    aiSays({ intent: "list_songs" });
    expect(await send(phone, "mere gaane dikhao")).toContain("Tumhare gaane");
    aiSays({ intent: "help" });
    expect(await send(phone, "tum kya kar sakte ho")).toContain("BARZ bot ye kar sakta hai");
    aiSays({ intent: "beat_link", url: "https://x.example/beat.mp3" });
    expect(await send(phone, "ye beat le lo https://x.example/beat.mp3")).toContain(
      "Beat import ho rahi hai",
    );
    aiSays({ intent: "other" });
    expect(await send(phone, "salam bhai")).toContain("Samajh nahi aaya");
  });

  it("falls back to keywords when the AI is over budget or answers badly", async () => {
    const { artist, phone } = await linked();
    const { budget } = aiModule(ctx.core);
    const reservation = await budget.reserve(
      artist.id,
      ctx.config.ai.dailyBudgetUsd * 1_000_000,
      ctx.fakes.clock.now(),
    );
    const calls = ctx.fakes.ai.calls.length;
    expect(await send(phone, "idea budget khatam")).toContain("Idea save ho gaya");
    expect(ctx.fakes.ai.calls.length).toBe(calls);
    await budget.release(reservation);

    ctx.fakes.ai.answerNext("pocket_parse", { intent: "new_song" }, { intent: "nope" });
    expect(await send(phone, "new Kachra: ek / do")).toContain(
      "Naya gaana 'Kachra' bana diya, 2 bars",
    );
    expect(ctx.fakes.ai.calls.length).toBe(calls + 2);
  });
});

describe("J-WA-07 which song", () => {
  async function twoRaats(artist: Artist) {
    const first = await createSong(artist, { title: "Raat ki baat" });
    const second = await createSong(artist, { title: "Lambi raat" });
    return { first, second };
  }

  it("asks which song, then adds to the second on '2'", async () => {
    const { artist, phone } = await linked();
    const stranger = await whatsappArtist(ctx);
    await createSong(stranger, { title: "Raat ki baat" });
    const { first, second } = await twoRaats(artist);

    expect(await send(phone, "add raat: neend nahi aati")).toBe(
      "Kaunsa gaana? 1) Lambi raat 2) Raat ki baat. Number bhejo.",
    );
    expect(await send(phone, "2")).toBe(`'Raat ki baat' mein 1 bars add ho gaye. ${ADDED_TAIL}`);
    expect(textsOf((await draftOfSong(artist, first.id)).draft)).toEqual([["neend nahi aati"]]);
    expect((await draftOfSong(artist, second.id)).draft.sections).toHaveLength(0);
    // The choice is used up.
    expect(await send(phone, "2")).toContain("Samajh nahi aaya");
  });

  it("drops the choice on other text, a number outside the list, or expiry", async () => {
    const { artist, phone } = await linked();
    const { first, second } = await twoRaats(artist);

    await send(phone, "add raat: pehla");
    expect(await send(phone, "kya haal")).toContain("Samajh nahi aaya");
    expect(await send(phone, "1")).toContain("Samajh nahi aaya");

    await send(phone, "add raat: doosra");
    expect(await send(phone, "5")).toContain("Samajh nahi aaya");
    expect(await send(phone, "1")).toContain("Samajh nahi aaya");

    await send(phone, "add raat: teesra");
    ctx.fakes.clock.advance(POCKET_CHOICE_TTL_MS + 1000);
    expect(await send(phone, "1")).toContain("Samajh nahi aaya");

    for (const song of [first, second]) {
      expect((await draftOfSong(artist, song.id)).draft.sections).toHaveLength(0);
    }
  });

  it("answers a song deleted meanwhile, a full draft and two conflicts without changing it", async () => {
    const { artist, phone } = await linked();
    const { first, second } = await twoRaats(artist);

    await send(phone, "add raat: gaya");
    expect((await artist.browser.delete(`/songs/${second.id}`)).status).toBe(204);
    expect(await send(phone, "1")).toBe(
      "Ye gaana ab studio mein nahi hai. Dobara 'add <gaana>: <bars>' bhejo.",
    );

    const sizes = [...Array<number>(6).fill(DRAFT_BARS_PER_SECTION_MAX), 16];
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(DRAFT_BARS_MAX);
    await saveDraft(
      artist,
      first.id,
      0,
      draftOf(
        ...sizes.map((size, s) =>
          Array.from({ length: size }, (_, b) => `${String(s)}-${String(b)}`),
        ),
      ),
    );
    expect(await send(phone, "add raat ki baat: aur")).toBe(
      "Is gaane ka draft bhar gaya hai. Studio mein jagah banao, phir bars bhejo.",
    );

    const fresh = await createSong(artist, { title: "Taaza" });
    const save = vi.spyOn(songsModule(ctx.core).ctx.songs, "saveDraft");
    try {
      save.mockResolvedValueOnce(null);
      expect(await send(phone, "add taaza: pehli koshish")).toContain("'Taaza' mein 1 bars");
      save.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      expect(await send(phone, "add taaza: doosri koshish")).toBe(
        "Gaana abhi kahin aur edit ho raha tha. Thori der baad dobara bhejo.",
      );
    } finally {
      save.mockRestore();
    }
    expect(textsOf((await draftOfSong(artist, fresh.id)).draft)).toEqual([["pehli koshish"]]);
    expect((await draftOfSong(artist, first.id)).revision).toBe(1);
  });

  it("never finds another artist's song, and says when nothing matches or no bars came", async () => {
    const { artist, phone } = await linked();
    const other = await whatsappArtist(ctx);
    const theirs = songDetail.parse((await other.browser.post("/songs", { title: "Chupa" })).body);
    await createSong(artist, { title: "Mera" });

    expect(await send(phone, "add chupa: chori ka bar")).toBe(
      "'chupa' naam ka koi gaana nahi mila.\nTumhare gaane:\n1. Mera",
    );
    expect((await draftOfSong(other, theirs.id)).revision).toBe(0);
    expect(await send(phone, "add mera")).toBe(
      "Koi bar nahi mila. Aise likho: add <gaana>: pehla bar / doosra bar",
    );
  });
});

describe("J-WA-10 privacy for songs from WhatsApp", () => {
  it("logs no message text", () => {
    const output = captured.output();
    expect(output).toContain("whatsapp message handled");
    for (const text of sentTexts.filter((item) => item.length > 12)) {
      expect(output).not.toContain(text);
    }
  });
});
