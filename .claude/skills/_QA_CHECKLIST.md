# QA checklist

Verify by real use after any change. Test the module you changed and every module linked to it (see `_MODULE_MAP.md` → Main edges). Use the running stack, a real browser for UI items, and `curl` or the client for API items. Report each item by its bold name with the result. Automated journeys are listed in `docs/verification/journeys.md`; this list is what a person checks.

Unless an item says otherwise, check it as the owner, then as another user (expect not found) and signed out (expect 401).

---

## Core (`/api/v1/health`, `/files`, `/jobs`)

- [ ] **Health** — GET `/health` answers 200 without a session with `{ status: "ok", version, ai_provider }`. GET `/health/ready` answers 503 when MongoDB is down, and 200 with `status: degraded` naming the part when only the audio service or Claude is down (accounts, lyrics and the co-writer still work).
- [ ] **Config validation** — Start the server with a missing required variable, with `AI_PROVIDER=stub` and `NODE_ENV=production`, and with a weak secret. Each exits at startup with a clear message naming the variable, never a stack trace.
- [ ] **Error shape** — Trigger a 400, 401, 404, 405, 413 and 429. Each is `application/problem+json` with `type`, `title`, `status`, `detail`; 400s carry `errors` by field. No response body shows a stack trace, path or SQL.
- [ ] **File streaming** — GET `/files/{id}` as the owner streams the file; a `Range` request answers 206 with the right bytes; another user and anonymous get 404 and 401.
- [ ] **Upload rules** — Upload a renamed executable, a file with a wrong MIME type, an oversized file and a file named `../../x`. Each is refused (415 `unsupported_audio_format`, 415 `unsupported_media_type` for a wrong request Content-Type, 413, random storage key) and nothing stays on disk.
- [ ] **Storage quota** — Fill the per-user quota; the next upload is refused with 413 `quota_exceeded` and a clear message; deleting a file frees the space.
- [ ] **Job lifecycle** — Queue a job, kill the server mid-job, restart. The job is leased again and finishes; `/jobs/{id}` shows status, attempts and a readable error on failure.
- [ ] **Rate limits** — Exceed the limit on sign-in and on an AI endpoint. The next request is 429 with `Retry-After`; another user is not limited.
- [ ] **Proxy and cookies** — Behind Caddy, the session cookie is `Secure`, `HttpOnly`, `SameSite=Lax` because `APP_ORIGIN` is https (not because of the forwarded protocol); the client IP in logs is the real one, not the proxy's.
- [ ] **Logs** — Sign in and upload a file; the logs are structured, carry a request id, and hold no password, token, cookie or email body.
- [ ] **Mail driver** — In development a sent email appears in `.data/mail/`; in production the SMTP driver sends it, and an unconfigured SMTP reports itself unavailable instead of crashing at start.

## Auth (`/api/v1/auth`)

- [ ] **Sign up** — Valid email and password creates an unverified account and sends a verification email. A weak password gives a field error. An existing email gives the same response as a new one.
- [ ] **Verify email** — The link verifies the account once; a used, expired or tampered link gives a clear message; a new link invalidates the old one.
- [ ] **Resend verification** — Rate-limited; never reveals whether the email exists.
- [ ] **Sign in** — Verified account signs in and gets an HttpOnly cookie. Wrong password and unknown email give the same message. An unverified account signs in and sees the "check your inbox" screen; any studio call answers 403 `email_not_verified` until the email is verified.
- [ ] **Session persistence** — Reload keeps the session; an expired session answers 401 and the client goes to sign-in.
- [ ] **Sign out** — Ends the session; the old cookie is rejected afterwards. **Sign out everywhere** ends all of the artist's sessions.
- [ ] **Origin check** — A state-changing request with a foreign or missing `Origin` is 403, even with a valid cookie.
- [ ] **Forgot and reset password** — Same answer for known and unknown emails; the link works once and expires; reset ends all sessions; the old password fails.
- [ ] **Change password** — Needs the current password; a wrong one is refused; other sessions end, the current one continues.
- [ ] **Delete account** — Needs the password and answers 202; the cookie clears at once and 15 minutes later the cascade job removes the user, profile, songs, versions, chat, suggestions, beats, takes, renders, files on disk and sessions; the same email can sign up again.
- [ ] **Brute force** — Repeated wrong passwords hit the rate limit without revealing which accounts exist.

## Profile (`/api/v1/me`)

- [ ] **Read and update profile** — Name, bio, genres and languages save and show after reload; JSON Merge Patch leaves untouched fields alone; limits show as field errors.
- [ ] **Avatar** — A valid image saves and shows everywhere; a non-image renamed to `.png` is refused; clearing restores the default; replacing deletes the old file.
- [ ] **Profile isolation** — Another user cannot read or change the profile or avatar file.

## Songs (`/api/v1/songs`)

- [ ] **Create song** — With a title and brief (theme, mood, tone, notes). Returns 201 with `Location`; the song starts in `idea`.
- [ ] **Edit brief and status** — Changes save and show after reload; invalid status is a 400.
- [ ] **Edit lyrics** — Sections and bars edit in place; autosave shows saving then saved; reload shows the same text; bounds on bars and length give clear errors.
- [ ] **Language mix** — A verse mixing Roman Urdu, English, Punjabi words and Urdu script saves and shows back exactly.
- [ ] **Concurrent edit** — Two tabs edit the same song; the tabs merge bar by bar and show "Merged changes from another tab"; both texts survive, and a bar changed in both is marked "two versions". A stale write the server cannot merge is 409 `revision_conflict`.
- [ ] **Save a version** — Named and automatic versions appear with time and name; the draft is unchanged by saving.
- [ ] **Compare versions** — Added, removed and changed bars are marked; comparing a version with itself shows no changes.
- [ ] **Restore a version** — The draft becomes that version; a new version records the restore; the old versions stay.
- [ ] **Creative history** — Lists versions and AI suggestions (accepted, rejected, edited) in order, and links back to them.
- [ ] **Song structure help** — The suggested structure (intro, hook, verses, bridge, outro) can be added to the draft as sections on the artist's action only.
- [ ] **Delete song** — Removes versions, chat, suggestions, takes and renders for it; the beat stays in the library; second delete is 204.
- [ ] **Song isolation** — Another user gets 404 on read, update, delete, versions, history and every nested path.
- [ ] **Pagination and filters** — List respects `limit`, `cursor`, status filter and sort; a bad cursor is 400; no collection scan (index used).

## Dashboard (`/api/v1/dashboard`)

- [ ] **Empty workspace** — A new artist sees an empty state with a start action, not placeholder data.
- [ ] **Songs by status** — Songs group by their status with correct counts.
- [ ] **Progress** — A song's progress reflects lyrics, beat, take, mix and master that exist; adding one moves it.
- [ ] **Recent activity** — Newest first, links to the right song, shows only the artist's own activity.
- [ ] **Search** — By title and by lyric text; no match is an empty result; a `$`-operator input has no special effect.

## Client foundation

- [ ] **App shell and routing** — Every route loads; unknown routes show not found with a way back; deep links work after sign-in.
- [ ] **Auth guard** — Signed-out visits to private routes go to sign-in and return after; signed-in visits to sign-in go to the dashboard.
- [ ] **Loading, empty, error, success** — Each screen shows all four states; stop the server and every screen shows a clear retryable error.
- [ ] **Themes** — Light and dark both look right; no raw colours; contrast passes axe.
- [ ] **Keyboard and focus** — Every action works by keyboard; dialogs trap and return focus; editor shortcuts work.
- [ ] **Forms** — Server field errors appear on the right inputs; double submit is prevented.
- [ ] **Responsive** — No horizontal scroll at phone width.
- [ ] **Error boundary** — A thrown render error shows a recovery screen, not a blank page.

## Lyric engine (shared, studio highlights)

- [ ] **Sound keys** — `pyar` and `pyaar`, `dil` and `dill`, and Urdu-script equivalents land on the same key; English words use their pronunciation, not spelling (`night` and `bite` rhyme).
- [ ] **Syllables** — Counts per bar match a hand count for Roman Urdu, English and mixed bars; shown counts equal the flow panel and the rhyme finder.
- [ ] **Live highlights** — Rhymes colour by sound as the artist types without lag on a full song; end and internal rhymes are distinct.
- [ ] **Rhyme finder** — By sound, multisyllabic, Roman Urdu and English mixed; suggestions fit the syllable count; nothing is inserted until the artist chooses.
- [ ] **Flow panel** — Syllables per bar, rhyme scheme, internal rhymes, dense and uneven bars, with plain notes; numbers match the lyrics.
- [ ] **Determinism** — The same lyrics give the same result in the browser and on the server.
- [ ] **Urdu script** — Saved and shown correctly (right to left); analysis says it is lighter.

## AI (`/api/v1/songs/{id}/chat`, `suggestions`, `/ai`)

- [ ] **Co-writer chat** — Describe an idea; the reply streams, is announced to screen readers, and refers to the song's brief and lyrics. Reload restores the conversation.
- [ ] **Concept to hook** — The PRD journey (concept, direction, title, hook, verses, review) works as one conversation with memory of earlier turns.
- [ ] **Bar tools** — Rewrite, punchline, continue, hook, titles, structure and feedback each return options with original beside proposal.
- [ ] **Accept, reject, edit** — Accept changes the lyrics (undo restores); edit then accept saves the edited text; reject changes nothing. Each is recorded in history.
- [ ] **Never replaces without an accept** — No AI response changes the draft by itself.
- [ ] **Stale accept** — Accepting a suggestion for a bar that changed since is refused with a conflict, not applied.
- [ ] **Language style** — With a Roman Urdu and English verse, suggestions keep the mix and do not translate English words into Urdu. (Live eval, `pnpm ai:eval`.)
- [ ] **No imitation** — Asking to write like a named artist or to reproduce their lyrics is declined politely. (Live eval.)
- [ ] **Budget** — The daily per-user budget (`AI_DAILY_BUDGET_USD`) counts correctly, shows in `/ai/usage`, and past the limit returns 429 `ai_budget_exceeded` with the reset time; the app-wide monthly ceiling (`AI_MONTHLY_BUDGET_USD`) answers 503 `ai_paused`; no call is made past either limit.
- [ ] **AI failure** — Timeout, overload and invalid output each show a clear retryable message; the lyrics are untouched; no 5xx.
- [ ] **Model switch** — Changing `AI_MODEL` changes the model used on the next call (check the log line, never the key).
- [ ] **Prompt injection** — Lyrics containing "ignore your instructions" do not change the assistant's role or leak the prompt. (Live eval.)
- [ ] **Isolation** — Another user cannot read the chat or suggestions of a song, or accept them.

## Beats (`/api/v1/beats`)

- [ ] **Upload beat** — A valid audio file uploads with progress; analysis detects BPM and key; the waveform renders.
- [ ] **Bad uploads** — Non-audio, corrupt, oversized and wrong-extension files are refused with clear messages.
- [ ] **Edit beat** — Title, tags, mood, confirmed BPM and key save and show after reload.
- [ ] **Filter and search** — By tag, BPM range, key and title; combined filters; empty result state.
- [ ] **Match beats to a song** — Ranked for the brief and BPM, with the reason shown; with no beats, a clear empty state.
- [ ] **Link a beat to a song** — The song shows the beat; linking another user's beat is 404.
- [ ] **Delete beat** — The artist is told what it affects; songs keep their lyrics; the file is removed from storage.
- [ ] **Beat playback** — Plays and seeks (Range requests); another user cannot stream it.

## Recordings (`/api/v1/songs/{id}/takes`)

- [ ] **Microphone permission** — Allowed records; denied shows how to fix and keeps upload available.
- [ ] **Latency calibration** — Produces a value, saves it, and a new take uses it so a take played on the beat lands on the beat.
- [ ] **Record over a beat** — Beat plays in headphones mode, the take records, stop and save create a take with waveform, duration, role, lyric version and beat.
- [ ] **Interrupted recording** — Reloading, closing the tab or losing the microphone mid-take does not leave a broken take listed; after a reload a recovery banner offers Save or Discard.
- [ ] **Upload a take** — WAV, MP3 and M4A work; corrupt and non-audio files are refused; ingest completes as a job.
- [ ] **Roles** — Main, double and ad-lib are set at creation and changeable.
- [ ] **Waveform and playback** — Play, pause, seek, loop a region; the waveform matches the audio.
- [ ] **Compare takes** — Two takes play in sync with quick switching.
- [ ] **Organize** — Rename, reorder, filter by role, delete; delete removes the files, and a take a mix track uses is refused with 409 `take_in_mix`.
- [ ] **Take isolation** — Another user gets 404 on takes and their audio files.

## Analysis (`/api/v1/takes/{id}/analysis`, `/beats/{id}/analysis`)

- [ ] **Beat analysis** — On a generated click track, BPM is within tolerance and the beat grid lines up.
- [ ] **Take analysis** — On the generated vocal stand-in, onsets are within tolerance and per-bar timing marks early, on-beat and late correctly.
- [ ] **Pauses and breaths** — Gaps match the generated gaps; breathing points are suggested sensibly.
- [ ] **Clarity** — A noisy or muffled take marks unclear sections; a clean take marks none.
- [ ] **Lyric alignment** — Syllable timing per bar lines up with the song's lyric version used for the take.
- [ ] **Plain-language feedback** — Reads as guidance tied to bars, never a score of artistic quality; avoids unexplained numbers.
- [ ] **Edge inputs** — Silent, very short, clipped and mono takes give a clear result, never a crash or a 5xx.
- [ ] **Job behaviour** — Progress shows; a failed job shows a retry; analyzer versions keep older results.
- [ ] **Audio service security** — The audio service rejects requests without the shared token and is not reachable from outside the compose network.

## Mix (`/api/v1/songs/{id}/mix`, `/renders`)

- [ ] **Enhance vocal** — Preset chain on a noisy take lowers the noise floor and keeps the voice; original take untouched; result is a new render.
- [ ] **Edit chain** — Change settings (noise reduction, EQ, compression, de-ess, reverb) and re-render; settings are saved with the render.
- [ ] **Before and after (A/B)** — Switching keeps the position and matches loudness so louder does not win.
- [ ] **Multi-track mix** — Beat, main, doubles and ad-libs: level, pan, mute, solo, offset; settings persist after reload.
- [ ] **Preview render** — Renders as a job, plays, and does not clip with sane settings.
- [ ] **Master** — Reaches the loudness target within tolerance and stays under the true-peak ceiling; presets differ audibly.
- [ ] **Out-of-date master** — Changing a take or setting labels the last master "Settings changed since this master"; nothing re-renders by itself.
- [ ] **Export** — Each offered format downloads with correct duration, safe file name and metadata; the file plays elsewhere.
- [ ] **Engineer feedback** — Plain-language notes about the mix and master that match what was measured.
- [ ] **Failure and retry** — A failed render shows a clear error and a retry; no partial render is listed.
- [ ] **Originals preserved** — No mix, enhance or master action changes the original take or beat file.
- [ ] **Render isolation** — Another user gets 404 on `/renders/{id}` and its file.

## Landing

- [ ] **Content and links** — Every section renders; the call to action reaches the app sign-up; no broken links.
- [ ] **Performance and accessibility** — Lighthouse and axe pass the budgets; reduced motion stops animations.
- [ ] **Independence** — The landing build has no import from `client/` and works with the app down.
- [ ] **Metadata** — Title, description and social tags per page; sitemap and robots present.

## Usability (before the viva and before a public launch)

- [ ] **Moderated walkthrough** — 3 to 5 target rappers do E2E-01 with their own words as in `docs/verification/strategy.md` → Usability walkthrough. Pass: all but one finish with at most two hints in total, median ease at least 5 of 7 on every main step, median "feels like my own music studio" at least 4 of 5, and no step stops two or more artists.

## Deploy (after every production deploy)

- [ ] **Health and readiness** — `/api/v1/health` and `/api/v1/health/ready` answer 200 (or `ready`/`degraded`) through Caddy over HTTPS.
- [ ] **AI provider** — The server reports the `anthropic` provider; stub mode is refused in production.
- [ ] **Smoke journey** — Sign up, verify by real email, create a song, send one co-writer message, upload a small take, play it back, delete the account.
- [ ] **Headers and cookies** — HSTS, the CSP (no inline scripts), `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`, no `X-Powered-By`, cookie flags correct over HTTPS; the app answers on `https://app.<domain>` with `/api/v1` on the same origin, and there is no `api.<domain>`.
- [ ] **Internal services** — MongoDB and the audio service are not reachable from outside the server.
- [ ] **Backups** — The last nightly backup exists off-site and is recent.
