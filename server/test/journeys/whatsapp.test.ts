import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftState, ideaPage, songPage, whatsappReply, WHATSAPP_CODE_TTL_MS } from "@barz/shared";
import { userDataDeleters } from "../../src/modules/auth/user-data.js";
import { captureLogger } from "../support/fixtures.js";
import { expectProblem, signUpAndSignIn, type AuthTestApp } from "./auth.harness.js";
import { createSong, type Artist } from "./songs.harness.js";
import {
  BOT_NUMBER,
  buildWhatsappTestApp,
  INTEGRATION_TOKEN,
  linkPhone,
  message,
  newCode,
  newPhone,
  postInbound,
  say,
  statusOf,
  whatsappArtist,
} from "./whatsapp.harness.js";

const HOUR_MS = 60 * 60 * 1000;
const captured = captureLogger();
let ctx: AuthTestApp;
const sentTexts: string[] = [];
const usedCodes: string[] = [];
const usedPhones: string[] = [];

beforeAll(async () => {
  ctx = await buildWhatsappTestApp({ logger: captured.logger });
});

afterAll(async () => {
  await ctx.close();
});

async function sayAndRemember(from: string, text: string, extra: object = {}) {
  sentTexts.push(text);
  usedPhones.push(from);
  return say(ctx, from, text, extra);
}

async function codeFor(artist: Artist) {
  const created = await newCode(artist);
  usedCodes.push(created.code);
  return created;
}

async function ideasOf(artist: Artist) {
  const response = await artist.browser.get("/ideas");
  expect(response.status).toBe(200);
  return ideaPage.parse(response.body);
}

describe("J-WA-01 link and unlink", () => {
  it("links a phone with a code, shows it masked, and unlinks it", async () => {
    const artist = await whatsappArtist(ctx);
    expect(await statusOf(artist)).toEqual({
      enabled: true,
      linked: false,
      phone_masked: null,
      linked_at: null,
      bot_number: BOT_NUMBER,
    });

    const response = await artist.browser.post("/me/whatsapp/link-codes");
    expect(response.status).toBe(201);
    expect(response.headers.location).toBe("/api/v1/me/whatsapp");
    const created = await codeFor(artist);
    expect(created.code).toMatch(/^\d{6}$/);
    expect(created.bot_number).toBe(BOT_NUMBER);
    expect(new Date(created.expires_at).getTime() - ctx.fakes.clock.now().getTime()).toBe(
      WHATSAPP_CODE_TTL_MS,
    );

    const phone = newPhone();
    const linked = await sayAndRemember(phone, `link ${created.code}`);
    expect(linked).toEqual({
      reply: "WhatsApp connect ho gaya ✅ Ab 'help' likho.",
      forward_to_owner: null,
      sender: "artist",
    });

    const status = await statusOf(artist);
    expect(status).toMatchObject({ linked: true, phone_masked: `+92••••••${phone.slice(-4)}` });
    expect(status.linked_at).not.toBeNull();
    expect(JSON.stringify(status)).not.toContain(phone.slice(2));

    // A code works once.
    const reused = await sayAndRemember(newPhone(), `link ${created.code}`);
    expect(reused.reply).toContain("code kaam nahi kiya");

    expect((await artist.browser.delete("/me/whatsapp")).status).toBe(204);
    expect((await statusOf(artist)).linked).toBe(false);
    expect((await artist.browser.delete("/me/whatsapp")).status).toBe(204);

    const stranger = await sayAndRemember(phone, "salam unlinked");
    expect(stranger.reply).toContain("Account banao");
    expect(stranger.forward_to_owner).not.toBeNull();
  });

  it("replaces the old code with a new one, and refuses expired codes", async () => {
    const artist = await whatsappArtist(ctx);
    const first = await codeFor(artist);
    const second = await codeFor(artist);
    expect((await say(ctx, newPhone(), `link ${first.code}`)).reply).toContain("kaam nahi");

    ctx.fakes.clock.advance(WHATSAPP_CODE_TTL_MS + 1000);
    expect((await say(ctx, newPhone(), `link ${second.code}`)).reply).toContain("kaam nahi");

    const third = await codeFor(artist);
    await linkPhoneWithCode(newPhone(), third.code);
  });

  async function linkPhoneWithCode(phone: string, code: string) {
    expect((await say(ctx, phone, `link ${code}`)).reply).toContain("connect ho gaya");
  }

  it("answers 409 to a linked artist and 429 to the sixth code in an hour", async () => {
    const linkedArtist = await whatsappArtist(ctx);
    await linkPhone(ctx, linkedArtist);
    expectProblem(
      await linkedArtist.browser.post("/me/whatsapp/link-codes"),
      409,
      "already_linked",
    );

    const artist = await whatsappArtist(ctx);
    for (let i = 0; i < 5; i += 1) {
      await codeFor(artist);
    }
    const limited = await artist.browser.post("/me/whatsapp/link-codes");
    expectProblem(limited, 429, "rate_limited");
    expect(limited.headers["retry-after"]).toBeDefined();
  });

  it("refuses a phone already linked to another artist and leaves both as they were", async () => {
    const first = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, first);
    const second = await whatsappArtist(ctx);
    const code = await codeFor(second);

    const refused = await say(ctx, phone, `link ${code.code}`);
    expect(refused.reply).toBe("Ye number pehle se ek BARZ account se connected hai.");
    expect((await statusOf(second)).linked).toBe(false);
    expect((await statusOf(first)).phone_masked).toContain(phone.slice(-4));

    // The second artist's code was not spent.
    await linkPhoneWithCode(newPhone(), code.code);
  });

  it("links a phone to only one of two artists racing for it", async () => {
    const [a, b] = [await whatsappArtist(ctx), await whatsappArtist(ctx)];
    const [codeA, codeB] = [await codeFor(a), await codeFor(b)];
    const phone = newPhone();
    const replies = await Promise.all([
      say(ctx, phone, `link ${codeA.code}`),
      say(ctx, phone, `link ${codeB.code}`),
    ]);
    const texts = replies.map((reply) => reply.reply);
    expect(texts.filter((text) => text?.includes("connect ho gaya"))).toHaveLength(1);
    expect(texts.filter((text) => text?.includes("pehle se"))).toHaveLength(1);
    const linked = [(await statusOf(a)).linked, (await statusOf(b)).linked];
    expect(linked.filter(Boolean)).toHaveLength(1);
  });

  it("stops a phone after 10 wrong codes in an hour", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = newPhone();
    const { code } = await codeFor(artist);
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 10; i += 1) {
      expect((await say(ctx, phone, `link ${wrong}`)).reply).toContain("kaam nahi");
    }
    const blocked = await say(ctx, phone, `link ${code}`);
    expect(blocked.reply).toContain("Bohat zyada");
    expect((await statusOf(artist)).linked).toBe(false);

    ctx.fakes.clock.advance(HOUR_MS + 1000);
    const fresh = await codeFor(artist);
    expect((await say(ctx, phone, `link ${fresh.code}`)).reply).toContain("connect ho gaya");
  });

  it("refuses anonymous and unverified callers", async () => {
    expectProblem(await ctx.agent().get("/me/whatsapp"), 401, "unauthenticated");
    expectProblem(await ctx.agent().post("/me/whatsapp/link-codes"), 401, "unauthenticated");
    expectProblem(await ctx.agent().delete("/me/whatsapp"), 401, "unauthenticated");
    const unverified = await signUpAndSignIn(
      ctx,
      "wa-unverified@example.com",
      ctx.agent("192.0.2.77"),
    );
    expectProblem(await unverified.post("/me/whatsapp/link-codes"), 403, "email_not_verified");
    expectProblem(await ctx.agent().put("/me/whatsapp", {}), 401, "unauthenticated");
  });

  it("answers 405 for other methods", async () => {
    const artist = await whatsappArtist(ctx);
    expectProblem(await artist.browser.put("/me/whatsapp", {}), 405, "method_not_allowed");
    expectProblem(await artist.browser.get("/me/whatsapp/link-codes"), 405, "method_not_allowed");
  });
});

describe("J-WA-02 token and availability", () => {
  it("refuses a missing or wrong token and a session cookie alone", async () => {
    const body = message(newPhone(), "help");
    expectProblem(await postInbound(ctx, body, { token: null }), 401, "invalid_integration_token");
    expectProblem(
      await postInbound(ctx, body, { token: "x".repeat(44) }),
      401,
      "invalid_integration_token",
    );
    expectProblem(
      await postInbound(ctx, body, { token: "short" }),
      401,
      "invalid_integration_token",
    );

    const artist = await whatsappArtist(ctx);
    const cookieOnly = await artist.browser.post("/integrations/whatsapp/messages", body);
    expectProblem(cookieOnly, 401, "invalid_integration_token");
  });

  it("never lets the token open a session route", async () => {
    const response = await ctx
      .agent()
      .getWithHeaders("/me/whatsapp", { "X-Integration-Token": INTEGRATION_TOKEN });
    expectProblem(response, 401, "unauthenticated");
  });

  it("answers 400 to a body that fails the contract or a sender that is not a phone", async () => {
    const phone = newPhone();
    const bad = async (body: object, code = "validation_failed") => {
      expectProblem(await postInbound(ctx, body), 400, code);
    };
    await bad({ from: phone, text: "x" });
    await bad({ message_id: "m-1", text: "x" });
    await bad({ message_id: "m-2", from: phone, text: "x".repeat(4001) });
    await bad({ message_id: "m-3", from: phone, text: "x", extra: true });
    await bad({ message_id: "m-4", from: phone, text: "x", media: { url: "u" } });
    await bad(message("120363025555555555@g.us", "group"), "invalid_sender");
    await bad(message("203614123456789@lid", "hidden"), "invalid_sender");
    await bad(message("not a phone", "x"), "invalid_sender");
  });

  it("answers 413 to a body over 16 KB, 404 to unknown paths and 405 to other methods", async () => {
    const big = await postInbound(ctx, { ...message(newPhone(), "x"), pad: "y".repeat(17_000) });
    expectProblem(big, 413, "payload_too_large");
    const unknown = await request(ctx.app)
      .post("/api/v1/integrations/nothing")
      .set("X-Integration-Token", INTEGRATION_TOKEN)
      .send({});
    expect(unknown.status).toBe(404);
    const wrongMethod = await request(ctx.app)
      .get("/api/v1/integrations/whatsapp/messages")
      .set("X-Integration-Token", INTEGRATION_TOKEN);
    expect(wrongMethod.status).toBe(405);
  });

  it("answers 429 to the 21st message from one phone in a minute", async () => {
    const phone = newPhone();
    for (let i = 0; i < 20; i += 1) {
      await say(ctx, phone, "help");
    }
    const limited = await postInbound(ctx, message(phone, "help"));
    expectProblem(limited, 429, "rate_limited");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    // Another phone is not affected.
    await say(ctx, newPhone(), "help");
  });

  it("answers 503 when WhatsApp is off", async () => {
    const off = await buildWhatsappTestApp({ enabled: false });
    try {
      const artist = await whatsappArtist(off);
      expect(await statusOf(artist)).toMatchObject({ enabled: false, linked: false });
      expectProblem(
        await artist.browser.post("/me/whatsapp/link-codes"),
        503,
        "whatsapp_unavailable",
      );
      expect((await artist.browser.delete("/me/whatsapp")).status).toBe(204);
      expectProblem(
        await postInbound(off, message(newPhone(), "help")),
        503,
        "integration_unavailable",
      );
      expectProblem(
        await postInbound(off, message(newPhone(), "help"), { token: null }),
        503,
        "integration_unavailable",
      );
    } finally {
      await off.close();
    }
  });
});

describe("J-WA-03 idempotency", () => {
  it("runs a redelivered message once", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const body = message(phone, "idea pehli dafa");
    sentTexts.push("pehli dafa");
    const first = whatsappReply.parse((await postInbound(ctx, body)).body);
    expect(first.reply).toContain("Idea save ho gaya");
    expect(first.sender).toBe("artist");
    const again = await postInbound(ctx, body);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ reply: null, forward_to_owner: null, sender: null });
    expect((await ideasOf(artist)).total).toBe(1);
  });

  it("runs one of two identical requests sent at once", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const body = message(phone, "idea ek saath");
    const answers = await Promise.all([postInbound(ctx, body), postInbound(ctx, body)]);
    const replies = answers.map((answer) => whatsappReply.parse(answer.body).reply);
    expect(replies.filter((reply) => reply === null)).toHaveLength(1);
    expect((await ideasOf(artist)).total).toBe(1);
  });
});

describe("J-WA-04 strangers and leads", () => {
  it("greets a new number once a day, forwards every message and keeps the lead", async () => {
    const phone = newPhone();
    const first = await sayAndRemember(phone, "bhai beat chahiye");
    expect(first.reply).toContain("Account banao: http://localhost:5173/sign-up");
    expect(first.reply).toContain("http://localhost:5173/settings/whatsapp");
    expect(first.reply).toContain("link 123456");
    expect(first.reply).toContain("'agent' likho");
    expect(first.reply).toContain("Tumhara message team tak pohanch gaya hai");
    expect(first.sender).toBe("stranger");
    expect(first.forward_to_owner).toEqual({ text: `BARZ lead +${phone}:\nbhai beat chahiye` });

    ctx.fakes.clock.advance(60_000);
    const second = await sayAndRemember(phone, "reply karo");
    expect(second.reply).toBeNull();
    expect(second.forward_to_owner?.text).toContain("reply karo");

    const lead = await ctx.db.collection("whatsapp_leads").findOne({ phone: `+${phone}` });
    expect(lead).toMatchObject({ message_count: 2 });
    expect(lead?.last_message_at).toEqual(ctx.fakes.clock.now());
    expect(lead?.first_message_at).toEqual(new Date(ctx.fakes.clock.now().getTime() - 60_000));

    ctx.fakes.clock.advance(24 * HOUR_MS);
    expect((await sayAndRemember(phone, "kal wala")).reply).toContain("Account banao");
  });

  it("forwards a stranger's attachment as a placeholder, without its name or link", async () => {
    const phone = newPhone();
    const answer = await say(ctx, phone, null, {
      media: {
        url: "http://waha:3000/api/files/secret-file.mp3",
        mime: "audio/mpeg",
        filename: "secret-file.mp3",
        voice: false,
      },
    });
    expect(answer.forward_to_owner?.text).toBe(`BARZ lead +${phone}:\n[attachment]`);
    expect(answer.forward_to_owner?.text).not.toContain("secret-file");
  });

  it("treats every spelling of one number as one lead, and removes the lead on linking", async () => {
    const phone = newPhone();
    const local = `0${phone.slice(2, 5)} ${phone.slice(5)}`;
    await say(ctx, `+${phone.slice(0, 2)} ${phone.slice(2)}`, "one");
    await say(ctx, `${phone}@c.us`, "two");
    expect((await say(ctx, local, "three")).reply).toBeNull();
    const leads = ctx.db.collection("whatsapp_leads");
    expect(await leads.countDocuments({ phone: `+${phone}` })).toBe(1);

    await linkPhone(ctx, await whatsappArtist(ctx), phone);
    expect(await leads.countDocuments({ phone: `+${phone}` })).toBe(0);
  });

  it("does not forward a wrong link code to the owner", async () => {
    const answer = await say(ctx, newPhone(), "link 999999");
    expect(answer).toEqual({
      reply: expect.stringContaining("kaam nahi") as unknown,
      forward_to_owner: null,
      sender: "stranger",
    });
  });
});

describe("J-WA-05 keyword commands", () => {
  beforeAll(() => {
    ctx.fakes.ai.available = false;
  });
  afterAll(() => {
    ctx.fakes.ai.available = true;
  });

  it("saves ideas with their links, and lists ideas and songs", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);

    expect((await sayAndRemember(phone, "ideas")).reply).toBe(
      "Abhi koi idea nahi. 'idea <text>' likh ke bhejo.",
    );
    expect((await sayAndRemember(phone, "list")).reply).toContain("Abhi koi gaana nahi");

    const saved = await sayAndRemember(
      phone,
      "Idea raat ki train​\nref https://youtu.be/abc and https://youtu.be/abc",
    );
    expect(saved.reply).toBe("Idea save ho gaya 💡 (1 ideas). Dekho: http://localhost:5173/ideas");
    const [idea] = (await ideasOf(artist)).items;
    expect(idea).toMatchObject({
      text: "raat ki train\nref https://youtu.be/abc and https://youtu.be/abc",
      links: ["https://youtu.be/abc"],
      source: "whatsapp",
    });

    for (let i = 0; i < 9; i += 1) {
      await sayAndRemember(phone, `idea number ${String(i)}`);
    }
    const ideaList = (await sayAndRemember(phone, "IDEAS")).reply ?? "";
    expect(ideaList.split("\n")).toHaveLength(1 + 8 + 1);
    expect(ideaList).toContain("1. number 8");
    expect(ideaList).toContain("Sab ideas: http://localhost:5173/ideas");

    await createSong(artist, { title: "Shehar ki raat" });
    await createSong(artist, { title: "Dhoop" });
    const songs = (await sayAndRemember(phone, "songs")).reply ?? "";
    expect(songs).toBe("Tumhare gaane:\n1. Dhoop (idea)\n2. Shehar ki raat (idea)");
  });

  it("starts songs and adds bars with the keyword forms", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const started = (await sayAndRemember(phone, "new Shehar: raat ki train / khaali platform"))
      .reply;
    const [song] = songPage.parse((await artist.browser.get("/songs")).body).items;
    expect(started).toBe(
      `Naya gaana 'Shehar' bana diya, 2 bars ke saath. Studio mein kholo: http://localhost:5173/songs/${String(song?.id)}`,
    );
    const added = await sayAndRemember(phone, "add shehar\nneend nahi aati\njaagta hoon raat bhar");
    expect(added.reply).toBe(
      "'Shehar' mein 2 bars add ho gaye. Undo chahiye to studio mein purana version restore karo.",
    );
    const draft = draftState.parse(
      (await artist.browser.get(`/songs/${String(song?.id)}/draft`)).body,
    );
    expect(draft.draft.sections.map((section) => section.bars.map((bar) => bar.text))).toEqual([
      ["raat ki train", "khaali platform"],
      ["neend nahi aati", "jaagta hoon raat bhar"],
    ]);
    expect(draft.draft.sections[1]?.label).toBe("WhatsApp");
  });

  it("answers help, unknown text and commands that are not built yet with the help text", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const help = (await sayAndRemember(phone, "help")).reply ?? "";
    expect(help).toContain("idea <text>");
    expect(help).toContain("new <naam>");
    expect(help).toContain("add <gaana>");
    expect(help).toContain("beat <link>");
    for (const text of ["kya haal hai", ""]) {
      const answer = await say(ctx, phone, text);
      expect(answer.reply).toBe(`Samajh nahi aaya. 'help' likho.\n\n${help}`);
      expect(answer.forward_to_owner).toBeNull();
    }
    expect((await say(ctx, phone, "link 123456")).reply).toBe(
      "Ye number pehle se ek BARZ account se connected hai.",
    );
    expect((await ideasOf(artist)).total).toBe(0);
  });

  it("asks for typed bars on a voice note and imports other audio files as beats", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const media = { url: "http://waha:3000/f.ogg", mime: "audio/ogg; codecs=opus", filename: null };
    const voice = await say(ctx, phone, null, { media: { ...media, voice: true } });
    expect(voice.reply).toBe("Voice notes abhi nahi chalte. Bar likh ke bhejo.");
    const file = await say(ctx, phone, "caption", { media: { ...media, voice: false } });
    expect(file.reply).toContain("Beat import ho rahi hai");
  });

  it("answers the idea cap without saving", async () => {
    const artist = await whatsappArtist(ctx);
    const phone = await linkPhone(ctx, artist);
    const now = new Date();
    await ctx.db.collection("ideas").insertMany(
      Array.from({ length: 500 }, (_, index) => ({
        owner_id: new Types.ObjectId(artist.id),
        text: `seed ${String(index)}`,
        links: [],
        source: "web",
        song_id: null,
        created_at: now,
        updated_at: now,
      })),
    );
    expect((await say(ctx, phone, "idea one more")).reply).toContain("limit (500)");
    expect((await ideasOf(artist)).total).toBe(500);
  });
});

describe("J-WA-05 object access", () => {
  it("lets a linked phone read and write only its own artist's data", async () => {
    const owner = await whatsappArtist(ctx);
    const other = await whatsappArtist(ctx);
    await createSong(other, { title: "Doosre ka gaana" });
    await other.browser.post("/ideas", { text: "doosre ka idea" });
    const phone = await linkPhone(ctx, owner);

    await say(ctx, phone, "idea sirf mera");
    expect((await ideasOf(owner)).total).toBe(1);
    expect((await ideasOf(other)).items.map((idea) => idea.text)).toEqual(["doosre ka idea"]);
    expect((await say(ctx, phone, "list")).reply).toContain("Abhi koi gaana nahi");
    const ideas = (await say(ctx, phone, "ideas")).reply ?? "";
    expect(ideas).toContain("sirf mera");
    expect(ideas).not.toContain("doosre");

    // Another artist's unlink never touches this link.
    expect((await other.browser.delete("/me/whatsapp")).status).toBe(204);
    expect((await statusOf(owner)).linked).toBe(true);
    expect((await statusOf(other)).linked).toBe(false);
  });
});

describe("J-WA-09 account deletion", () => {
  it("removes the user's link, code and pending choice, and nobody else's", async () => {
    const leaving = await whatsappArtist(ctx);
    const staying = await whatsappArtist(ctx);
    const phone = `+${await linkPhone(ctx, leaving)}`;
    const stayingPhone = `+${await linkPhone(ctx, staying)}`;
    const waiting = await whatsappArtist(ctx);
    await codeFor(waiting);
    const strangerPhone = newPhone();
    await say(ctx, strangerPhone, "hello");
    const conversations = ctx.db.collection("whatsapp_conversations");
    const expires_at = new Date(Date.now() + 600_000);
    for (const owned of [phone, stayingPhone]) {
      await conversations.insertOne({
        phone: owned,
        kind: "pick_song",
        payload: { intent: "add_to_song", bars: [], song_ids: [] },
        expires_at,
        created_at: expires_at,
        updated_at: expires_at,
      });
    }

    const deleter = userDataDeleters(ctx.core).find((entry) => entry.module === "whatsapp");
    expect(deleter).toBeDefined();
    await deleter?.deleter(leaving.id);
    await deleter?.deleter(leaving.id);

    expect((await statusOf(leaving)).linked).toBe(false);
    expect(await conversations.countDocuments({ phone })).toBe(0);
    expect(await conversations.countDocuments({ phone: stayingPhone })).toBe(1);
    expect((await statusOf(staying)).linked).toBe(true);
    expect(await ctx.db.collection("whatsapp_link_codes").countDocuments()).toBeGreaterThan(0);
    expect(
      await ctx.db.collection("whatsapp_leads").countDocuments({ phone: `+${strangerPhone}` }),
    ).toBe(1);
  });
});

describe("J-WA-10 privacy", () => {
  it("logs no message text, full phone number or code", () => {
    const output = captured.output();
    expect(output).toContain("whatsapp message handled");
    // Short commands such as "ideas" also appear in request paths; the free text is what matters.
    for (const text of sentTexts.filter((item) => item.length > 12)) {
      expect(output).not.toContain(text.split("\n")[0]);
    }
    for (const phone of usedPhones) {
      expect(output).not.toContain(phone);
    }
    for (const code of usedCodes) {
      expect(output).not.toContain(`link ${code}`);
      expect(output).not.toContain(`"${code}"`);
    }
    expect(output).not.toContain("test-only-integration-token");
  });
});
