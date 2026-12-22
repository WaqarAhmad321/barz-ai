// The WhatsApp + Chatwoot journey against a running stack, with no phone. It plays WAHA: it posts
// WAHA's webhooks to n8n and records what n8n would send to WhatsApp. How to run it is in
// docs/runbooks/whatsapp.md; it needs the network alias `waha` while the real WAHA is stopped.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const N8N = "http://n8n:5678/webhook";
const CHATWOOT = "http://chatwoot:3000/api/v1/accounts/1";
const BARZ = `${required("BARZ_URL")}/api/v1`;
// US 555-01xx numbers are reserved for fiction, so no test can reach a person.
const STRANGER = `1202555${String(Math.floor(Math.random() * 50)).padStart(4, "01")}`;
const ARTIST = `1202555${String(50 + Math.floor(Math.random() * 50)).padStart(4, "01")}`;
const WAIT_MS = 15_000;
const QUIET_MS = 3_000;

interface Message {
  content: string | null;
  message_type: number;
  private: boolean;
  sender?: { type?: string };
}
interface Conversation {
  id: number;
  status: string;
  labels: string[];
  messages: Message[];
  meta: { assignee?: { id: number } | null; sender: { id: number; phone_number: string } };
}
interface Sent {
  chatId: string;
  text: string;
}
const INCOMING = 0;
const OUTGOING = 1;
// WhatsApp hides some senders behind an @lid id; WAHA resolves it to the number.
const STRANGER_LID = "998877665544@lid";

const sent: Sent[] = [];
let wahaDown = false;

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Set ${name}.`);
  return value;
}

const waha = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk: Buffer) => (body += chunk.toString()));
  request.on("end", () => {
    if (request.url === "/api/sendText" && !wahaDown) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- n8n's own body; the journey asserts on it.
      sent.push(JSON.parse(body) as Sent);
    }
    response.statusCode = wahaDown ? 500 : 201;
    response.setHeader("content-type", "application/json");
    const isLid = request.url?.includes("/lids/") === true;
    response.end(JSON.stringify(isLid ? { lid: STRANGER_LID, pn: `${STRANGER}@c.us` } : {}));
  });
});

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${String(response.status)}`);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the journey asserts on the fields it reads.
  return (text === "" ? null : JSON.parse(text)) as T;
}

function chatwoot<T>(path: string, method = "GET", body?: object): Promise<T> {
  return call<T>(`${CHATWOOT}${path}`, {
    method,
    headers: {
      api_access_token: required("CHATWOOT_API_TOKEN"),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function conversationOf(phone: string): Promise<Conversation | undefined> {
  const list = await chatwoot<{ data: { payload: Conversation[] } }>("/conversations?status=all");
  const found = list.data.payload.find((item) => item.meta.sender.phone_number === `+${phone}`);
  if (found === undefined) return undefined;
  const messages = await chatwoot<{ payload: Message[] }>(
    `/conversations/${String(found.id)}/messages`,
  );
  return { ...found, messages: messages.payload.filter((message) => message.message_type < 2) };
}

async function until(
  phone: string,
  what: string,
  done: (conversation: Conversation) => boolean,
): Promise<Conversation> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const conversation = await conversationOf(phone);
    if (conversation !== undefined && done(conversation)) return conversation;
    if (Date.now() > deadline) {
      throw new Error(`Timed out: ${what}\n${JSON.stringify(conversation, null, 2)}`);
    }
    await sleep(300);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function whatsapp(
  phone: string,
  body: string,
  options: { id?: string; fromMe?: boolean; from?: string } = {},
) {
  await call(`${N8N}/waha-inbound`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: "message",
      session: "default",
      payload: {
        id: options.id ?? `false_${phone}@c.us_${randomUUID()}`,
        from: options.from ?? `${phone}@c.us`,
        fromMe: options.fromMe ?? false,
        body,
        hasMedia: false,
        _data: { pushName: phone === STRANGER ? "Test Stranger" : "Test Artist" },
      },
    }),
  });
}

const sentTo = (phone: string): string[] =>
  sent.filter((message) => message.chatId === `${phone}@c.us`).map((message) => message.text);
const has = (conversation: Conversation, type: number, text: string): boolean =>
  conversation.messages.some(
    (message) => message.message_type === type && !!message.content?.includes(text),
  );
const pass = (what: string): void => {
  console.log(`ok   ${what}`);
};

async function studioSession(): Promise<Record<string, string>> {
  const headers = { "content-type": "application/json", origin: required("BARZ_ORIGIN") };
  const response = await fetch(`${BARZ}/auth/sessions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email: required("BARZ_EMAIL"), password: required("BARZ_PASSWORD") }),
  });
  assert.equal(response.ok, true, `studio login: ${String(response.status)}`);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]);
  return { ...headers, cookie: cookie.join("; ") };
}

async function strangerJourney(): Promise<void> {
  const id = `false_${STRANGER}@c.us_${randomUUID()}`;
  await whatsapp(STRANGER, "Salam, beat chahiye", { id });
  const first = await until(STRANGER, "greeting and lead label", (conversation) => {
    return has(conversation, OUTGOING, "Salam! Ye BARZ AI hai") && conversation.labels.length > 0;
  });
  assert.deepEqual(first.labels, ["lead"]);
  assert.equal(first.status, "open");
  assert.equal(first.messages.length, 2);
  assert.equal(first.messages.at(-1)?.sender?.type, "agent_bot");
  assert.equal(sentTo(STRANGER).length, 1);
  pass("a stranger lands in the inbox as a lead, with the bot's greeting");

  await whatsapp(STRANGER, "Salam, beat chahiye", { id });
  await whatsapp(STRANGER, "typed on the bot's own phone", { fromMe: true });
  await sleep(QUIET_MS);
  assert.equal((await conversationOf(STRANGER))?.messages.length, 2);
  assert.equal(sentTo(STRANGER).length, 1);
  pass("a repeated delivery and an outgoing message change nothing");

  await chatwoot(`/conversations/${String(first.id)}/messages`, "POST", {
    content: "Haan ji, **kaunsi** beat?",
  });
  const answered = await until(STRANGER, "human label", (c) => c.labels.includes("human"));
  assert.deepEqual(sentTo(STRANGER).slice(1), ["Haan ji, *kaunsi* beat?"]);
  assert.deepEqual([...answered.labels].sort(), ["human", "lead"]);
  assert.equal(answered.messages.length, 3);
  pass("an agent's reply goes out on WhatsApp once and marks the chat as human");

  await whatsapp(STRANGER, "hidden number", { from: STRANGER_LID });
  await until(STRANGER, "message from a hidden number", (c) => has(c, INCOMING, "hidden number"));
  await sleep(QUIET_MS);
  assert.equal(sentTo(STRANGER).length, 2);
  pass("a hidden-number id lands in the same chat, and the bot stays silent there");
}

async function artistJourney(studio: Record<string, string>): Promise<void> {
  const { code } = await call<{ code: string }>(`${BARZ}/me/whatsapp/link-codes`, {
    method: "POST",
    headers: studio,
  });
  await whatsapp(ARTIST, `link ${code}`);
  const linked = await until(ARTIST, "artist label", (c) => c.labels.includes("artist"));
  assert.equal(has(linked, INCOMING, code), false);
  await whatsapp(ARTIST, "idea neon rain on the Lahore canal");
  await until(ARTIST, "idea reply", (c) => has(c, OUTGOING, "Idea save ho gaya"));
  assert.equal(sentTo(ARTIST).length, 2);
  pass("a linked artist is served by the bot, labelled artist, with the link code hidden");

  const agent = await call<{ id: number }>("http://chatwoot:3000/api/v1/profile", {
    headers: { api_access_token: required("CHATWOOT_API_TOKEN") },
  });
  await chatwoot(`/conversations/${String(linked.id)}/assignments`, "POST", {
    assignee_id: agent.id,
  });
  await whatsapp(ARTIST, "ideas");
  await until(ARTIST, "message during takeover", (c) => has(c, INCOMING, "ideas"));
  await sleep(QUIET_MS);
  assert.equal(sentTo(ARTIST).length, 2);
  pass("the bot is silent while a person is assigned, and the message still shows");

  await chatwoot(`/conversations/${String(linked.id)}/toggle_status`, "POST", {
    status: "resolved",
  });
  await whatsapp(ARTIST, "songs");
  const resumed = await until(ARTIST, "bot back after resolve", (c) => {
    return c.messages.at(-1)?.message_type === OUTGOING && c.status === "open";
  });
  assert.equal(resumed.meta.assignee ?? null, null);
  assert.deepEqual(resumed.labels, ["artist"]);
  assert.equal(sentTo(ARTIST).length, 3);
  pass("after the chat is resolved, the next message goes to the bot again");
}

async function failureJourney(): Promise<void> {
  const before = sent.length;
  const id = (await conversationOf(STRANGER))?.id;
  wahaDown = true;
  await chatwoot(`/conversations/${String(id)}/messages`, "POST", { content: "are you there?" });
  const noted = await until(STRANGER, "not delivered note", (c) =>
    has(c, OUTGOING, "Not delivered"),
  );
  wahaDown = false;
  assert.equal(noted.messages.at(-1)?.private, true);
  assert.equal(sent.length, before);
  pass("a reply WhatsApp refuses leaves a private note for the agent");

  const forged = {
    event: "message_created",
    id: Date.now(),
    message_type: "outgoing",
    private: false,
    content: "forged",
    sender: { type: "user" },
    conversation: { id, labels: ["lead", "human"], contact_inbox: { source_id: STRANGER } },
  };
  const post = (token: string, body: object) =>
    call(`${N8N}/chatwoot-agent?token=${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await post("wrong", forged);
  const token = required("CHATWOOT_WEBHOOK_TOKEN");
  await post(token, { ...forged, sender: { type: "agent_bot" } });
  await post(token, { ...forged, private: true });
  await sleep(QUIET_MS);
  assert.equal(sent.length, before);
  await post(token, forged);
  await sleep(QUIET_MS);
  await post(token, forged);
  await sleep(QUIET_MS);
  assert.equal(sent.length, before + 1);
  pass("bot messages, private notes, a wrong token and a repeated webhook are never sent");
}

async function eventJourney(): Promise<void> {
  await call(`${N8N}/barz-events`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-integration-token": required("N8N_EVENTS_TOKEN"),
    },
    body: JSON.stringify({ phone: `+${ARTIST}`, text: "Beat 'Test' library mein aa gayi" }),
  });
  await until(ARTIST, "event text", (c) => has(c, OUTGOING, "library mein aa gayi"));
  assert.equal(sentTo(ARTIST).length, 4);
  pass("a BARZ event shows in the inbox as well");
}

async function cleanUp(studio: Record<string, string>): Promise<void> {
  await call(`${BARZ}/me/whatsapp`, { method: "DELETE", headers: studio });
  // Both are looked up first: the list fails while a contact is being deleted.
  const chats = await Promise.all([STRANGER, ARTIST].map(conversationOf));
  for (const chat of chats) {
    if (chat !== undefined) await chatwoot(`/contacts/${String(chat.meta.sender.id)}`, "DELETE");
  }
}

waha.listen(3000);
const studio = await studioSession();
try {
  await strangerJourney();
  await artistJourney(studio);
  await failureJourney();
  await eventJourney();
  console.log("all journeys passed");
} finally {
  if (process.env.KEEP_TEST_CHATS !== "true") await cleanUp(studio);
  waha.close();
}
