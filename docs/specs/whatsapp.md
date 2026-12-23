# WhatsApp (WA)

## 1. Purpose and scope

The pocket inbox. A linked artist does quick studio work from WhatsApp in plain Roman Urdu or English: save an idea, start a song, add bars to a song, list songs and ideas, send a beat. A stranger who messages the BARZ number gets a welcome with a sign-up link, and the owner gets the message forwarded. Decision record: [0014](../decisions/0014-use-waha-with-n8n-as-the-whatsapp-integration-hub.md).

BARZ owns all the logic: who the sender is, what they want, and the changes to songs, ideas and beats. WAHA (the WhatsApp gateway) and n8n (the wiring) hold no product logic. n8n calls one token-protected endpoint and sends back what it returns.

This module extends the PRD (it has no WhatsApp section); the requirements below are the source.

Out of scope: voice-note transcription, groups, broadcasts and marketing messages, the daily prompt, mix and master alerts (the event pipe in §6.2 makes them easy to add), the official WhatsApp Business API.

## 2. Requirements

Words: a **link** ties one phone number to one artist. A **code** is the 6-digit number the artist types in WhatsApp to prove the number is theirs. A **lead** is a phone number with no link that wrote to the bot. The **integration endpoint** is `POST /integrations/whatsapp/messages`, called only by n8n.

### Linking

**FR-WA-01 Link code.** A verified artist asks for a code in Settings.
- Given a verified artist, when they POST `/me/whatsapp/link-codes`, then 201 with `code` (6 digits), `expires_at` (10 minutes ahead) and `bot_number` (E.164 or null when `WHATSAPP_BOT_NUMBER` is unset). Only a hash of the code is stored.
- Given an active code already exists, when a new one is created, then the old one stops working (one active code per user).
- Given 5 code requests in an hour, then the sixth is 429 `rate_limited`.
- Given `WHATSAPP_ENABLED=false`, then 503 `whatsapp_unavailable`.
- Given an artist who is already linked, then 409 `already_linked`.

**FR-WA-02 Link by message.** Sending `link 123456` from WhatsApp links the number.
- Given a valid unexpired code and a phone with no link, when the phone sends `link <code>`, then a link `{ user_id, phone, linked_at }` is created, the code is deleted in the same step (a code works once), any lead for the phone is removed, and the reply is the "linked" text.
- Given a wrong, expired or already used code, then the reply says the code did not work and how to get a new one. The answer is still 200.
- Given a phone linked to another artist, then the reply says the number is already connected to an account, and nothing changes.
- Given 10 wrong codes from one phone in an hour, then further link attempts get the "too many tries" reply until the hour passes.
- A phone number is linked to at most one artist, and an artist has at most one number.

**FR-WA-03 Status and masked number.** Settings shows whether WhatsApp is connected.
- `GET /me/whatsapp` returns `{ enabled, linked, phone_masked, linked_at, bot_number }`. `phone_masked` keeps the country code and the last four digits (`+92••••••4567`); the full number is never sent to the browser.
- Given `WHATSAPP_ENABLED=false`, then 200 with `enabled: false`, and the Settings card is hidden.

**FR-WA-04 Unlink.** The artist disconnects WhatsApp from Settings.
- Given a link, when the artist calls `DELETE /me/whatsapp`, then 204, the link, any active code and any pending conversation of that phone are deleted, and the number becomes a stranger again.
- Given no link, then 204 as well (the call is idempotent).

### The integration endpoint

**FR-WA-05 Token-authenticated endpoint.** n8n posts every inbound WhatsApp message to BARZ and gets the reply back.
- `POST /integrations/whatsapp/messages` takes `{ message_id, from, text, media: { url, mime, filename, voice } | null }` (`text` may be null for media with no caption, `filename` may be null, `voice` is true for a recorded voice note and defaults to false; unknown fields are refused) and answers `{ reply: string | null, forward_to_owner: { text } | null, sender: "artist" | "stranger" | null }`. `sender` says whether the number is linked once the message has run (null for a redelivery); n8n labels the Chatwoot conversation with it. Exact fields are in `shared/src/contracts/whatsapp.ts`.
- Given a missing or wrong `X-Integration-Token`, then 401 `invalid_integration_token`, and no work is done. The compare is constant-time.
- Given `WHATSAPP_ENABLED=false`, or no `INTEGRATION_TOKEN` configured, then 503 `integration_unavailable` and nothing is processed.
- Given a body that fails validation (`text` over 4,000 characters, a missing `message_id` or `from`, an unknown field), then 400 `validation_failed`; a body over 16 KB is 413.
- `from` is a phone number in any common spelling (`923001234567`, `+92 300 1234567`, `923001234567@c.us`); BARZ normalises it to E.164. A `from` that cannot be normalised (for example a group or a hidden-number id) is 400 `invalid_sender`.
- Session cookies never authenticate this route, and the token never authenticates any other route.

**FR-WA-06 Idempotent on `message_id`.** WAHA can redeliver a message; the artist's request must not run twice.
- Given a `message_id` seen before, then 200 `{ reply: null, forward_to_owner: null, sender: null }`, and no song, idea, beat or AI call is made again.
- Given two identical requests at the same moment, then exactly one runs; the other gets the empty answer.
- A `message_id` is remembered for 24 hours.

**FR-WA-07 Per-phone rate limit.** One chatty number cannot flood the studio.
- Given a phone sends more than 20 messages in a minute, then 429 `rate_limited` with `Retry-After`, and n8n sends nothing back.
- The limit counts messages from the phone, linked or not, before any parsing or AI call.

### Strangers and leads

**FR-WA-08 Stranger greeting and lead.** A number with no link gets a welcome and becomes a lead.
- Given a phone with no link, when it writes anything other than a `link <code>` command, then the lead (`phone`, `first_message_at`, `last_message_at`, `message_count`) is created or updated, and `forward_to_owner` is `{ text }` with the full number and the message text, so the owner can answer from his own WhatsApp.
- The greeting reply (sign-up link, how to connect WhatsApp, and a line that the team got the message) is sent when the lead is new or its last greeting was more than 24 hours ago. Otherwise `reply` is null, so a stranger who keeps writing is not answered by a robot every time, and `forward_to_owner` is still set.
- A stranger's attachment is never downloaded; the forward says "[attachment]".
- A `link <code>` attempt from a stranger, right or wrong, is never forwarded and never makes a lead: the forward would carry the code.
- The forward text is capped at 1,000 characters.

### Intents for a linked artist

**FR-WA-09 One router.** A linked artist's message becomes one intent, and each intent is one pure, unit-testable function.
- Intents: `save_idea`, `new_song`, `add_to_song`, `list_songs`, `list_ideas`, `beat_link`, `help`, `other`.
- A message with an audio attachment is a beat import (FR-WA-17) and skips parsing.
- Every reply is one WhatsApp message of at most 1,000 characters, in Roman Urdu with English mixed in (§3 lists the texts).
- Given `other`, then the reply says the bot did not understand and shows the `help` text.

**FR-WA-10 Parsing with AI.** Plain language works.
- The message goes to `ai.parsePocketMessage(user_id, text, song_titles)` with the artist's song titles (up to 50, newest first). It returns one intent through a structured-output schema.
- The call is counted in the artist's daily AI budget and rate of use like any AI call.
- Given the AI is unavailable, over budget, paused or returns invalid output, then the keyword parser (FR-WA-11) handles the message and the reply does not mention the failure unless the keyword parser also finds no command.
- Given a message that is a keyword command (`help`, `list`, `songs`, `ideas`, `link …`) or empty, then no AI call is made.
- Given the AI answers `other`, then the keyword parser still gets its try, so a clear `idea …` or `new …` is never lost to a model miss.

**FR-WA-11 Keyword commands.** Simple commands work with no AI.
- Commands are case-insensitive, matched at the start of the message: `idea <text>`, `new <title>` (the following lines are bars), `add <song> ` (the following lines are bars), `new <title>: <bars>` and `add <song>: <bars>` (bars after the colon too; `new: <bars>` has no title), `list` or `songs`, `ideas`, `beat <url>`, `help`, `link <code>`.
- A message with no recognised command and no AI result is `other`.
- The keyword parser and the AI return the same intent shape, so one dispatcher serves both.
- Bars are split on line breaks and on `/` (not between digits, so `24/7` stays one bar), trimmed, and blank ones dropped.

**FR-WA-12 Save an idea.**
- Given `save_idea` with text, then an idea `{ source: "whatsapp" }` is created through `ideas.createIdea` (links in the text are kept in `links`), and the reply confirms with the idea count.
- Given the artist is at the idea cap, then the reply says so and nothing is saved.

**FR-WA-13 New song.**
- Given `new_song` with an optional title and up to 16 bars (each cut to the song's bar limit), then a song is created through songs' create function with a draft of one `verse` section holding the bars, and the reply names the song, the bar count and a studio link (`<APP_ORIGIN>/songs/<id>`).
- Given no title, then the title is "Naya gaana".
- Given no bars, then an empty song is created.

**FR-WA-14 Add bars to a song.**
- Given `add_to_song` with a song query and bars, then `songs.findSongsByTitle(user_id, query)` returns the artist's matching songs (case-insensitive, accent-insensitive, tokens in any order, newest first, at most 5; never another artist's).
- Given exactly one match, or one whose normalised title equals the query, then `songs.appendSection(user_id, song_id, section, "whatsapp")` adds the bars as a new section at the end, labelled "WhatsApp". It first takes a `before_import` version snapshot, so the artist can undo with a restore in the studio. The reply says how many bars went in and mentions the undo.
- Given no match, then the reply says no song has that name and lists up to 5 recent songs.
- Given no bars, then the reply shows the `add <song>: <bars>` form and nothing changes.
- Given several matches, then a pending choice is stored (FR-WA-15) and the reply lists them.
- Given the song is archived, at its bar limit or deleted since the choice was listed, then the reply says why and nothing changes.
- Given a revision conflict while saving, then the append retries once; if it conflicts again, the reply asks the artist to try again.

**FR-WA-15 The "which song?" choice.** When a request is ambiguous the bot asks and waits.
- The conversation state `{ phone, kind: "pick_song", payload (intent and bars, candidate song ids), expires_at }` lives for 10 minutes. A phone has at most one.
- Given the next message is a number from the list (`2`, `2.` or `2)`), then the intent runs against that song and the state is deleted. The state holds the bars already cleaned and cut, so the number needs no second parse.
- Given any other message, or a number outside the list, then the state is deleted and the message is handled as a new message.
- Given the state has expired, then it is ignored, so a late "2" is an ordinary message.

**FR-WA-16 List songs and ideas.**
- `list_songs` replies with the 8 most recently active songs (title and status). `list_ideas` replies with the 8 newest ideas (first 60 characters each). An empty list says what to do next. A link to the full list is added when there are more.

**FR-WA-17 Send a beat.** (PRD §4.6)
- Given a message with an audio attachment that is not a voice note (`media.mime` starts with `audio/`, `media.voice` false), then an `import_beat` job is queued with source `attachment`; the reply says the import started and carries the rights note. A caption becomes the beat's title. The attachment also ends a pending which-song choice.
- Given `beat_link` with a YouTube link and `BEAT_IMPORT_YOUTUBE=true`, then the job is queued with source `youtube`. With the switch off, the reply says YouTube import is off and asks for the file or a direct link.
- Given `beat_link` with an https link whose path ends in an audio extension (`mp3`, `wav`, `m4a`, `flac`, `ogg`, `opus`, `aac`, `webm`), then the job is queued with source `link`.
- Given any other link, then it is saved as an idea with the link in `links`, and the reply says "idea mein save kar diya" and what link or file to send for a beat.
- Given an attachment that is not audio, then the reply says only audio files are imported.
- Every import reply says: only import beats you have the rights to use.
- Given 30 imports and uploads in an hour, or too many active import jobs, then the reply says "Thori der baad" to try again.
- The result arrives later as a WhatsApp message through the event pipe (§6.2). Import rules are in [beats.md](beats.md) FR-BEAT-18.

**FR-WA-18 Help.** `help` replies with the short list of what the bot does, with one example each.

### Privacy and deletion

**FR-WA-19 Privacy.** (NFR-PRIV)
- Message text, attachment names and link URLs are never logged. Logs carry the `message_id`, the intent, the outcome and the masked phone.
- Phone numbers are masked in the UI and in logs. The full number is stored only in `whatsapp_links`, `whatsapp_leads`, `whatsapp_conversations` and sent to the owner in a forward.
- Message text is stored only where the artist asked for it to land (a song, an idea) and, for at most 10 minutes, in a pending choice.

**FR-WA-20 Account deletion.** `whatsapp.delete_all_for_user(user_id)` removes the user's link, active code and the conversation state of their phone, and nothing of anyone else's. Auth calls it with the other modules ([auth.md](auth.md) FR-AUTH-11). Leads are not tied to a user and are not touched.

## 3. Screens and interactions

**Settings → WhatsApp card.** Its own Settings section, `/settings/whatsapp`; the nav lists it only when `enabled` is true, and the page shows "WhatsApp isn't turned on for this studio" if opened directly. Not linked: "Connect WhatsApp", a button "Get a code". The code shows large with a countdown and the line "Send `link 123456` to +92… on WhatsApp", a copy button and the bot number as a `wa.me` link. The card polls `GET /me/whatsapp` every 3 seconds while a code is showing and flips to linked when the number connects. Linked: the masked number, "Connected on <date>", an "Unlink" button that asks first. Expired code: "Code expired" and a new-code button. Errors show a toast with the reason (429: "Too many codes. Try again later.").

**Reply texts.** Roman Urdu with English mixed in, short, with a studio deep link where it helps. Constants live in the module, one per outcome. Core texts:
- Stranger, one message on several lines: who BARZ is; three steps to work from WhatsApp (sign up at <sign-up link>, open <WhatsApp settings link> and press "Get a code", send the code here as `link 123456`); "Kisi insaan se baat karni hai? 'agent' likho." (n8n hands the chat to the team, see the runbook); and "Tumhara message team tak pohanch gaya hai."
- Linked: "WhatsApp connect ho gaya ✅ Ab 'help' likho."
- Idea saved: "Idea save ho gaya 💡 (<n> ideas). Dekho: <link>"
- New song: "Naya gaana '<title>' bana diya, <n> bars ke saath. Studio mein kholo: <link>"
- Added: "'<title>' mein <n> bars add ho gaye. Undo chahiye to studio mein purana version restore karo."
- Ambiguous: "Kaunsa gaana? 1) <a> 2) <b>. Number bhejo."
- Beat started: "Beat import ho rahi hai ⏳ (only import beats you have the rights to use)"
- Beat done (event): "Beat '<title>' library mein aa gayi ✅ <bpm> BPM. Dekho: <origin>/beats/<id>"; without a BPM it says "BPM abhi pata nahi chala"
- Beat failed (event): "Beat import nahi ho saki: <reason>. File bhejo ya dusra link try karo." One reason text per failure reason, including `processing_failed`; a duplicate names the existing beat.
- Link that is not audio: "Ye seedha audio link nahi, isliye idea mein save kar diya 💡 ..."
- Too many imports: "Is ghante bohat beats aa gayi. Thori der baad dobara bhejo."
- Bars cut: the new-song and added replies add "(Sirf pehle 16 bars liye.)"
- No bars: "Koi bar nahi mila. Aise likho: add <gaana>: pehla bar / doosra bar"
- Not found: "'<query>' naam ka koi gaana nahi mila." and up to 5 recent songs
- Song gone, archived, draft full, save conflict: one line each saying why and what to do in the studio
- Unknown: "Samajh nahi aaya. 'help' likho."

## 4. API

All under `/api/v1`.

| Method | Path | Purpose | Who | Success | Errors (`code`) |
|---|---|---|---|---|---|
| POST | `/me/whatsapp/link-codes` | Create a link code | verified owner | 201 | 401, 403 `email_not_verified`, 409 `already_linked`, 429 `rate_limited`, 503 `whatsapp_unavailable` |
| GET | `/me/whatsapp` | Link status and masked number | verified owner | 200 | 401, 403 `email_not_verified` |
| DELETE | `/me/whatsapp` | Unlink | verified owner | 204 | 401, 403 `email_not_verified` |
| POST | `/integrations/whatsapp/messages` | Handle one inbound message | integration token only | 200 | 400 `validation_failed` / `invalid_sender`, 401 `invalid_integration_token`, 413, 429 `rate_limited`, 503 `integration_unavailable` |

The integration route is outside the session guard and the Origin check (n8n sends no `Origin`), and uses its own token middleware ([core.md](core.md) FR-CORE-25). In the OpenAPI file it sits under the `whatsapp` tag with `integration` access (401 `invalid_integration_token`, 503 `integration_unavailable`, no Origin check).

## 5. Data

Collections owned by whatsapp. Timestamps `created_at`, `updated_at` unless noted.

| Collection | Fields | Indexes |
|---|---|---|
| `whatsapp_links` | `user_id`, `phone` (E.164), `linked_at` | unique `{ user_id }`; unique `{ phone }` (lookup of every inbound message) |
| `whatsapp_link_codes` | `user_id`, `code_hash` (HMAC-SHA256 of the code, keyed with `INTEGRATION_TOKEN`), `expires_at` | unique `{ user_id }` (one active code); unique `{ code_hash }` (redeem); TTL on `expires_at` |
| `whatsapp_leads` | `phone`, `first_message_at`, `last_message_at`, `last_greeted_at`, `message_count` | unique `{ phone }` |
| `whatsapp_conversations` | `phone`, `kind` (`pick_song`), `payload` (intent, bars, candidate song ids), `expires_at` | unique `{ phone }`; TTL on `expires_at` |
| `whatsapp_processed_messages` | `message_id`, `created_at` | unique `{ message_id }`; TTL 24 h on `created_at` |

Retention: links live until unlinked or the account is deleted. Codes and pending choices expire by TTL. Leads are kept until the phone links (then the lead is deleted). Processed ids expire after 24 hours.

## 6. Jobs and integrations

### 6.1 Calls into other modules

- `ideas.createIdea`, `ideas.listRecent`, `ideas.countForUser` (ideas spec).
- `songs.createSong`, `songs.findSongsByTitle`, `songs.appendSection`, `songs.listForDashboard` (songs spec FR-SONG-26).
- `beats.enqueueImport` (beats FR-BEAT-18).
- `ai.parsePocketMessage` (ai FR-AI-26).
- Auth's `require_verified_user` guards the web routes. The integration route uses core's `requireIntegrationToken`.

### 6.2 The BARZ to n8n event pipe

- BARZ never talks to WAHA. It sends events to n8n, and n8n sends the WhatsApp message.
- `send_integration_event` (core job, [core.md](core.md) §6.3) POSTs `{ event, phone, text, data }` to `N8N_EVENTS_URL` with header `X-Integration-Token: <N8N_EVENTS_TOKEN>`. `text` is the finished reply, written by BARZ; n8n only delivers it.
- Events: `beat_imported` (`data: { beat_id, title, bpm }`, `bpm` null when analysis failed) and `beat_import_failed` (`data: { reason, title }`; `title` names the existing beat for `duplicate_beat` and is null otherwise).
- The job's payload is `{ event, data }` with the artist as the job's owner. The module registers `eventRecipient` with `core.events.setRecipientResolver`; it reads the phone from the user's `whatsapp_links` row and writes the text when the job runs, so neither is stored in the job. Given the user has no link (unlinked since), then the event is dropped.
- Given `N8N_EVENTS_URL` is unset, then no event job is queued and the import still completes.
- Retries: 5 attempts with core's backoff; a 4xx from n8n fails the job at once.

### 6.3 n8n workflows

JSON files in `n8n/workflows/`, imported on startup by the `n8n-import` one-shot, so they are versioned and can be shown in the viva. Infra is in the runbook.
- **Inbound.** Webhook from WAHA → drop group chats, status updates and the bot's own messages → if the message has media, take its URL, mime, filename and whether it is a voice note → HTTP request to the integration endpoint with the token → if `reply` is set, send it back through WAHA's send-text → if `forward_to_owner` is set, send its text to `OWNER_WHATSAPP_NUMBER` → on a 429 or 5xx, send nothing.
- **Events.** Webhook from BARZ, checks the token header → sends `text` to `phone` through WAHA.
- WAHA and n8n are reachable only on the internal Docker network; their dashboards bind to localhost or are reached over an SSH tunnel.

## 7. Rules and edge cases

1. **Stranger versus linked.** The sender's phone is looked up in `whatsapp_links` first. A linked phone never becomes a lead, and a `link` command from a linked phone gets "already connected".
2. **Phone spelling.** `+92 300…`, `0092 300…`, `92300…`, `92300…@c.us` and `0300…` (with the default country code `92`) all normalise to one E.164 value, so one person is never two leads.
3. **Empty text.** An empty `text` with no media is `other`. A media message with a caption uses the media rule.
4. **Over-long input.** Bars over 300 characters are cut at the song's bar limit; more than 16 bars are cut to 16 and the reply says so.
5. **Redelivery during processing.** The `message_id` is claimed before any work. A crash after the claim loses that one message; n8n does not retry on 5xx, so the artist sends it again.
6. **Linked while a code is pending in another tab.** Creating a code while linked is 409; unlinking and relinking works.
7. **Another artist's data.** Every lookup carries the linked user's id. A song query never matches another artist's titles, and a pending choice holds only the same user's song ids, which are checked again when the number arrives.
8. **Unlink during a pending import.** The import finishes, and its event is dropped (FR-WA-17, §6.2).
9. **Attachments.** WAHA hands n8n a media URL on the WAHA host. BARZ downloads it only from `WHATSAPP_MEDIA_ORIGIN`, with `WAHA_API_KEY` if set, and no redirects. Given `WHATSAPP_MEDIA_ORIGIN` unset, then the import fails with `download_failed`. Direct links from the artist go through the safe downloader instead ([core.md](core.md) FR-CORE-27).
10. **Voice notes.** n8n marks a recorded voice note with `media.voice: true`. BARZ does not import or transcribe it; the reply asks the artist to type the bar instead ("Voice notes abhi nahi chalte. Bar likh ke bhejo."). Only audio files and documents become beats.
11. **Attachment during a pending choice.** An attachment clears a pending which-song choice, as any message does, and is then handled as a beat or a refusal.

## 8. Security and limits

- The token is the only credential on the integration route. `INTEGRATION_TOKEN` and `N8N_EVENTS_TOKEN` are at least 32 characters, never logged, and redacted from error output.
- Rate limits: 5 link codes per hour per user; 10 wrong codes per hour per phone; 20 messages per minute per phone; imports share the beat upload limit of 30 per hour per user.
- `text` ≤ 4,000 characters; a body ≤ 16 KB.
- A code is 6 digits, valid 10 minutes, stored hashed, used once. The wrong-code limit is what keeps 10^6 guesses out of reach.
- Never logged: message text, attachment names, URLs, codes, full phone numbers.
- The unofficial gateway can get the number banned; that risk is accepted in the decision record. The bot runs on a spare SIM.

## 9. Verification

HTTP journeys (`server/test/journeys/whatsapp.test.ts`, real MongoDB; fake AI, fake audio service, fake downloader and a fake n8n event sink at the process edge; nothing calls WAHA, n8n or Claude):
- **J-WA-01 Link and unlink.** Artist POSTs a code → 201 → `link <code>` from a new phone → linked reply → `GET /me/whatsapp` shows the masked number → unlink → 204 and the phone is a stranger. Anonymous 401; unverified 403; second code replaces the first; expired, reused and wrong codes fail; 6th request in an hour 429; phone linked to another artist refused; already linked 409.
- **J-WA-02 Token and availability.** Missing token 401, wrong token 401, session cookie alone 401; `WHATSAPP_ENABLED=false` 503; invalid body 400; invalid sender 400; 21st message in a minute 429.
- **J-WA-03 Idempotency.** The same `message_id` twice → one idea, second answer empty; two parallel calls → one run.
- **J-WA-04 Stranger and lead.** Unknown phone → greeting and a forward with the number; second message the same day → no reply, forward still set; lead count and timestamps; linking removes the lead; attachment from a stranger not downloaded.
- **J-WA-05 Keyword commands.** `idea …`, `list`, `ideas`, `help`, `new <title>: a / b`, `add <song>` with bars on the next lines, with the AI marked unavailable; each reply checked; an idea exists in `GET /ideas`, the song and its two sections in `GET /songs/{id}/draft`.
- **J-WA-06 AI intents.** Fake AI returns each intent: new song (song and bars exist, title default), add to song (new section at the end, a `before_import` version exists, restoring it brings the old draft back), idea, lists, beat link, help, other. Fake AI over budget → keyword fallback; invalid output → fallback.
- **J-WA-07 Which song.** Two matching songs → numbered list → "2" adds to the second; other text cancels; expired choice ignored; a number outside the list; another artist's song with the same title never listed; a listed song deleted before the number; a full draft; revision conflict retried once, twice → "try again"; no bars → the `add` form.
- **J-WA-08 Beats** (`server/test/journeys/beats.import.test.ts`). Attachment, direct link and YouTube link each queue `import_beat` (the job's results are in beats J-BEAT-10); YouTube switch off → reply; non-audio link → saved as an idea; non-audio attachment → reply; caption → title; attachment with a pending choice → choice cleared; over the hourly limit → "Thori der baad" reply; the finished and failed events reach the fake sink with the phone and text; unlinked user's event dropped.
- **J-WA-09 Account deletion.** `delete_all_for_user` removes the link, code and conversation; another artist's untouched; leads untouched.
- **J-WA-10 Privacy.** Captured pino output during J-WA-01 to J-WA-08 contains no message text, no full phone number and no code.

Unit tests: phone normalisation and masking; code hashing and expiry; the keyword parser; the router for each intent; reply texts under 1,000 characters; the title matcher.

Browser journey: **E2E-WA-01** (`e2e/tests/e2e-wa-01-link.spec.ts`) Settings → Get a code → the test posts the code to the integration endpoint with the test token (standing in for n8n) → the card flips to connected with a masked number → an `idea` message appears on the Ideas page → Unlink → card back to "Connect".

The n8n workflow files are checked by a JSON test (valid JSON, the nodes and connections of each workflow, no secrets in them). Live check, by hand: scan the QR, link a phone, send an idea, a new song and a beat link.

## 10. Open questions

- **Hidden-number ids.** WAHA's NOWEB engine can deliver senders as `@lid` ids instead of phone numbers. n8n resolves them to a phone number through WAHA's lid lookup before calling BARZ; a sender it cannot resolve is refused by BARZ as `invalid_sender`.
