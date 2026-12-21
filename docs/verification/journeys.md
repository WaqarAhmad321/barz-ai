# Journeys

A journey is a real use of the system from start to finish, with expected results at each step. Two kinds exist.

- **API journeys** `J-<CODE>-NN` are Vitest + supertest tests on `createApp`. Each module spec defines its own in its Verification section. They live in `server/test/journeys/`.
- **Browser journeys** are Playwright tests against the running stack, one file per journey in `e2e/tests/`, named `<id in lower case>-<slug>.spec.ts`. Cross-module journeys are `E2E-NN` and are defined here. Module journeys are `E2E-<CODE>-NN` and are defined in the module spec; the index below lists them.

How they run, what is faked and how AI behaves without paid calls: [strategy.md](strategy.md).

## Conventions for every browser journey

- It signs up its own artist (unique email, verified through the mail file), so journeys never share state.
- AI runs in stub mode; steps that name AI output check the flow around it (streaming, accept, reject, edit), not the words.
- The microphone is a generated vocal; uploads are generated WAV files.
- After every save, the journey reloads and checks the saved value is shown.
- Each screen state reached gets an axe scan; console errors and 5xx responses fail the journey.
- "Expected" lists what the artist sees; steps use the visible labels.

## Index of module journeys

| Module | Journeys defined in | API and engine journeys | Browser journeys |
|---|---|---|---|
| core | [core.md](../specs/core.md#9-verification) | J-CORE-01..15 | none (E2E-17 covers recovery) |
| auth | [auth.md](../specs/auth.md#9-verification) | J-AUTH-01..12 | E2E-AUTH-01; E2E-02, E2E-14, E2E-18 |
| profile | [profile.md](../specs/profile.md#9-verification) | J-PROF-01..05 | E2E-PROF-01; E2E-03 |
| songs | [songs.md](../specs/songs.md#9-verification) | J-SONG-01..17 | E2E-SONG-01..07; E2E-04 |
| dashboard | [dashboard.md](../specs/dashboard.md#9-verification) | J-DASH-01..07 | E2E-DASH-01..04; E2E-05 |
| ideas | [ideas.md](../specs/ideas.md#9-verification) | J-IDEA-01..05 | E2E-IDEA-01 |
| whatsapp | [whatsapp.md](../specs/whatsapp.md#9-verification) | J-WA-01..10 | E2E-WA-01 |
| client foundation | [client.md](../specs/client.md#9-verification) | none | E2E-UI-01..15; E2E-15, E2E-17, E2E-18 |
| lyric engine | [lyric-engine.md](../specs/lyric-engine.md#9-verification) | J-LYR-01..09 (engine journeys, Vitest, no HTTP) | E2E-06 |
| ai | [ai.md](../specs/ai.md#9-verification) | J-AI-01..25 | E2E-07, E2E-08 |
| beats | [beats.md](../specs/beats.md#9-verification) | J-BEAT-01..09 | E2E-BEAT-01; E2E-09 |
| recordings | [recordings.md](../specs/recordings.md#9-verification) | J-REC-01..11 | E2E-REC-01..04; E2E-10, E2E-11 |
| analysis | analysis spec (pending owner decision) | J-ANA-01..10 | E2E-ANA-01..02; E2E-12 |
| mix | [mix.md](../specs/mix.md#9-verification) | J-MIX-01..16 | E2E-MIX-01..03; E2E-13 |
| landing | [landing.md](../design/landing.md#9-verification) (journey steps in [landing FLOWS.md](../../.claude/skills/landing/FLOWS.md)) | J-LAND-13..15 (unit checks) | J-LAND-01..12, J-LAND-15; E2E-16, E2E-18 |
| full product | PRD §6 and §10 | all | E2E-01 |

## E2E-01 The full creative flow

The demo journey from PRD §10. It is the one journey that must always pass; it is the viva demo.

It runs as `e2e/tests/e2e-01-full-creative-flow.spec.ts` on the real audio service and the stub AI provider. With Chrome's fake microphone the calibration chirps can't come back, so step 13 checks that calibration runs and reports, not that it passes; the double in step 16 is uploaded through the API.

| # | Step | Expected |
|---|---|---|
| 1 | Open the app signed out and choose sign up. Enter an email and a password; submit. | The app asks the artist to check their email. No studio access yet. |
| 2 | Open the verification link from `.data/mail/`. | The email is verified; the artist is signed in and lands on profile setup. |
| 3 | Fill the profile: artist name, bio, a generated avatar image, genres, languages (Roman Urdu, English). Save. | The profile is saved; after reload, every value and the avatar show. The artist reaches the empty dashboard. |
| 4 | On the empty dashboard choose to start a new song. | The new-song form opens; the dashboard shows an empty state, not placeholder data. |
| 5 | Describe the idea: a title, theme "fake friends who show up after success", mood, tone. Save. | The song exists in `idea` status; the studio editor opens with the brief shown. |
| 6 | Open the co-writer and send the idea as a message. | The reply streams in, announced in an `aria-live` region; the conversation is kept after reload. |
| 7 | Ask for hook ideas; accept one into a hook section. | The suggestion shows its original and proposal; the lyrics change only after the accept; the suggestion is marked accepted in history. |
| 8 | Write a verse of eight bars in the editor; the rhyme highlights update as the artist types. | Rhyming bars share colours by sound; autosave shows saved; the revision advances. |
| 9 | Select a bar and use a bar tool (rewrite). Reject the first suggestion, edit the second, accept it. | Rejecting changes nothing; the edited text is what lands in the bar; both actions appear in the suggestion history. |
| 10 | Open the rhyme finder on an end word. | Rhymes by sound appear, mixing Roman Urdu and English where natural. |
| 11 | Open the flow panel. | Syllables per bar, the rhyme scheme, internal rhymes and plain-language notes show and match the lyrics shown. |
| 12 | Open the beat step, upload a generated click-track beat at a known BPM, then select it for the song. | The beat's BPM is detected within tolerance and shown; the beat is linked to the song. |
| 13 | Open recording, calibrate latency, and record a take over the beat with the fake microphone; stop; save. | The take appears with a waveform and playback; it is tied to the current lyric version and the beat. |
| 14 | Open delivery analysis for the take and choose "Get feedback". | A progress state shows while the job runs, then timing against the beat per bar, rushed and late spots, breaths, clarity; the artist's request brings plain feedback. The feedback reads as guidance, not a score of quality. |
| 15 | Open the studio and apply an enhance chain to the take. | A new render is created; the original take is unchanged; before and after play. |
| 16 | Build a mix with the beat, the main take and a double; set levels; render a preview. | The preview renders and plays; the mix settings are saved after reload. |
| 17 | Master the mix; use A/B to compare master and mix preview. | The master reports loudness within tolerance of the target; A/B switches without losing position. |
| 18 | Export the master. | A downloadable audio file arrives; its duration matches the mix. |
| 19 | Save a named version of the song. | The version appears in history with its lyrics; restoring an older version creates a new version and keeps the old one. |
| 20 | Return to the dashboard. | The song shows its status, progress and recent activity, including the take and the version. |
| 21 | Sign out; open a song URL directly. | The artist is sent to sign in; after signing in they return to the song. |

## E2E-02 Account: sign up, verify, sign in, recover

| # | Step | Expected |
|---|---|---|
| 1 | Sign up with a weak password. | Field error on the password; nothing created. |
| 2 | Sign up with a valid email; try to sign in before verifying. | The sign-in succeeds and the studio sends the artist to "Check your inbox" with a Resend option; no studio data loads. |
| 3 | Resend, open the newest link; open the older link. | The newest verifies; the older shows a clear invalid or used message. |
| 4 | Sign out and sign in with a wrong password, then the right one. | Wrong password gives a generic message; the right one signs in. Reload keeps the session. |
| 5 | Run forgot password for the email and for an unknown email. | The same confirmation both times; only the real address gets a mail. |
| 6 | Use the reset link; sign in with the new password. | The old password fails; other sessions are signed out. |
| 7 | Change the password from settings. | Needs the current password; works; the session continues. |
| 8 | Delete the account with the password confirmation. | The artist is signed out; signing in fails; the data is gone. |

## E2E-03 Artist profile

| # | Step | Expected |
|---|---|---|
| 1 | Edit name, bio, genres and languages; save. | Saved and shown after reload. |
| 2 | Upload a valid avatar, then a file renamed to `.png` that is not an image. | The first shows everywhere the avatar appears; the second is refused with a clear message. |
| 3 | Save an over-long bio. | A field error shows the limit. |
| 4 | Clear the avatar. | The default avatar shows. |

## E2E-04 Songs, versions and history

| # | Step | Expected |
|---|---|---|
| 1 | Create a song, edit lyrics in sections, change status. | Autosave shows saving then saved; reload keeps everything. |
| 2 | Open the same song in two tabs and edit both. | The tabs merge bar by bar and show "Merged changes from another tab"; both texts survive, and a bar changed in both is marked "two versions". |
| 3 | Save a named version, edit more, save another. | Both versions list with times and names. |
| 4 | Compare two versions. | Added, removed and changed bars are marked. |
| 5 | Restore an older version. | The draft changes to it; a new version records the restore; nothing is deleted. |
| 6 | Open creative history. | Versions and AI suggestions (accepted, rejected, edited) are listed in order. |
| 7 | Delete the song. | It leaves the dashboard; its takes and versions are gone; opening the old URL shows not found. |

## E2E-05 Dashboard

| # | Step | Expected |
|---|---|---|
| 1 | Open the dashboard with no songs. | An empty state with a clear start action. |
| 2 | Create songs in different statuses and add a take to one. | Songs group by status; progress reflects what exists (lyrics, beat, take, mix). |
| 3 | Search by title and by a word in the lyrics. | Matching songs show; no match shows an empty result, not an error. |
| 4 | Check recent activity. | The latest actions show in order and link to the right song. |

## E2E-06 Lyric tools: highlights, rhyme finder, flow panel

| # | Step | Expected |
|---|---|---|
| 1 | Type bars with Roman Urdu spelling variants of the same rhyme (for example `pyar` and `pyaar`). | The variants highlight as one rhyme group. |
| 2 | Type a mixed Roman Urdu and English multisyllabic rhyme. | It is recognised as a rhyme by sound, not by spelling. |
| 3 | Open the rhyme finder on a word. | Suggestions are ranked by sound, with matching syllable counts offered; choosing one inserts it only on the artist's action. |
| 4 | Open the flow panel on bars of different lengths. | Per-bar syllable counts match the lyrics; the dense bar and the outlier are called out in plain language. |
| 5 | Paste a bar in Urdu script. | The text is saved and shown; analysis is lighter and says so. |
| 6 | Edit a bar. | Highlights and the flow panel update within the NFR budget without a page reload. |

## E2E-07 Co-writer conversation

| # | Step | Expected |
|---|---|---|
| 1 | Open the co-writer on a song with a brief and some lyrics; ask for title ideas. | Streamed reply; the stub tag shows in the test run. |
| 2 | Reload mid-conversation. | The conversation is restored in order. |
| 3 | Trigger a timeout through the stub trigger phrase. | A clear, retryable error message; the lyrics are untouched. |
| 4 | Exhaust the daily AI budget. | A clear budget message with when it resets; no further call is made. |
| 5 | Ask for feedback on the whole song. | The reply refers to the song's actual lyrics; the lyrics are unchanged. |

## E2E-08 Bar tools and suggestions

| # | Step | Expected |
|---|---|---|
| 1 | Select a bar and run rewrite, punchline, continue, hook, titles, structure and feedback in turn. | Each returns one or more options; each shows original beside proposal. |
| 2 | Accept one; check the editor. | The bar changes; undo restores the original. |
| 3 | Edit a proposal, then accept. | The edited text lands; the suggestion is marked edited. |
| 4 | Reject one. | Nothing changes; it stays in history as rejected. |
| 5 | Edit the target bar in another tab, then accept the old suggestion. | A conflict message; no stale overwrite. |

## E2E-09 Beat library

| # | Step | Expected |
|---|---|---|
| 1 | Upload a generated click track at a known BPM. | Analysis runs; BPM and key show; the waveform renders. |
| 2 | Correct the BPM and add tags. | Saved and kept after reload. |
| 3 | Filter by tag, BPM range and key; search by title. | Results match; an empty result shows an empty state. |
| 4 | Upload a non-audio file and an oversized file. | Clear refusals; nothing stored. |
| 5 | Open matches for a song. | Beats ranked for the song's brief and BPM, with the reason shown. |
| 6 | Delete a beat used by a song. | The artist is told what it affects; the song keeps its lyrics and shows no beat. |

## E2E-10 Recording in the browser

| # | Step | Expected |
|---|---|---|
| 1 | Deny the microphone permission, then open recording. | A clear message explains how to allow it; upload remains available. |
| 2 | Allow the microphone and run latency calibration. | A latency value is shown and saved. |
| 3 | Record over the beat, stop and save, as main role. | A take appears with waveform, duration and role. |
| 4 | Record a double and an ad-lib. | Each is saved under its role. |
| 5 | Reload during no recording; then start a recording and reload mid-way. | The saved takes remain; a recovery banner offers Save or Discard for the interrupted recording; nothing is saved as a broken take without the artist's choice. |

## E2E-11 Takes: upload, organize, compare

| # | Step | Expected |
|---|---|---|
| 1 | Upload a generated WAV as a take. | It is ingested; the waveform and duration appear. |
| 2 | Upload an unsupported or corrupt file. | A clear refusal; no take created. |
| 3 | Rename a take and change its role. | Saved after reload. |
| 4 | Compare two takes. | Both play in sync from the same position, with switching and the waveforms side by side. |
| 5 | Delete a take a mix track uses; then remove the track from the mix and delete again. | The first delete is refused ("remove it from the mix first", 409 `take_in_mix`). After the track is removed, the take disappears from the list and compare, and its files are gone from storage. |

## E2E-12 Delivery analysis

| # | Step | Expected |
|---|---|---|
| 1 | Open analysis for a take made from the generated vocal stand-in over the click track. | A progress state, then results. |
| 2 | Read the timing view. | Each bar shows early, on-beat or late against the beat, matching the generated offsets within tolerance. |
| 3 | Read pauses and breaths, and clarity. | Pauses match the generated gaps; unclear sections are marked with plain wording. |
| 4 | Press "Get feedback", then read it. | A progress state, then plain-language guidance tied to the bars (clicking an item selects its bar); no claim of quality. |
| 5 | Re-run after changing the beat's BPM. | A new analysis replaces the display; earlier ones are kept (the three newest per take), not deleted. |
| 6 | Analyse a silent take. | A clear "no vocal found" result, not an error. |

## E2E-13 Studio: enhance, mix, master, A/B, export

| # | Step | Expected |
|---|---|---|
| 1 | Enhance a noisy generated take with the preset chain. | A new render; before and after play; measured noise floor is lower; the original is intact. |
| 2 | Adjust the chain and re-render. | A new render with its settings recorded; the earlier render remains. |
| 3 | Open the mixer with beat, main, double, ad-lib; set levels, pan and mute. | Settings persist after reload; a preview renders. |
| 4 | Master with a loudness target. | The reported loudness is within tolerance of the target; the true peak stays under the ceiling. |
| 5 | Use A/B between before and after, and between mix and master. | Switching keeps the playback position; levels are matched so louder does not sound better. |
| 6 | Export in each offered format. | Files download; durations match; the file names are safe. |
| 7 | Change a take after mastering. | The last master is labelled "Settings changed since this master"; nothing re-renders on its own. |
| 8 | Arm the audio fault switch (`POST /api/v1/test/audio-faults`, `mode: unavailable`, core FR-CORE-21), then render. | After the retries, a clear error with Retry; no half-written render is listed; Retry after clearing the switch renders. |

## E2E-14 Privacy between artists

| # | Step | Expected |
|---|---|---|
| 1 | Artist A creates a song, beat, take and render; copies their URLs. | All exist for A. |
| 2 | Artist B signs in and opens each of A's URLs, including the direct file URLs. | Each shows not found; no file streams; nothing from A appears in B's lists or search. |
| 3 | B tries to attach A's beat to a B song through the UI-reachable paths. | Refused as not found. |
| 4 | A deletes their account. | A's files are gone from storage; B is unaffected. |

## E2E-15 Theme, layout and accessibility sweep

| # | Step | Expected |
|---|---|---|
| 1 | Visit every route in light and dark themes. | Axe finds no serious or critical violation; no placeholder text. |
| 2 | Use the studio editor with the keyboard only. | Every action is reachable; shortcuts work; focus is never lost; dialogs trap and return focus. |
| 3 | Resize to phone width. | No horizontal page scroll; the studio remains usable or says what is desktop-only. |
| 4 | Set reduced motion. | Animations stop. |

## E2E-16 Landing site

| # | Step | Expected |
|---|---|---|
| 1 | Open the landing build. | Content, the features and the call to action show; no console errors. |
| 2 | Follow the call to action. | It reaches the app sign-up page. |
| 3 | Run axe and Lighthouse; set reduced motion. | No serious violations; budgets met; animations stop under reduced motion. |
| 4 | Check page metadata and the sitemap. | Titles, descriptions and social tags are present. |

## E2E-17 Failure and recovery

| # | Step | Expected |
|---|---|---|
| 1 | Expire the session (clear the cookie) on an open studio page, then act. | The artist is sent to sign in and returns to the page afterwards; unsaved lyrics are not lost silently. |
| 2 | Cut the network while editing, then restore it. | The editor shows offline, queues the save, and saves on return without a conflict. |
| 3 | Take the audio service down and upload a take. | The take is kept and its analysis shows a retryable failure; restarting the service lets the job finish. |
| 4 | Open an unknown route and an unknown song id. | A clear not-found page with a way back. |
| 5 | Exceed an auth rate limit. | A clear "try again later" message. |

## E2E-18 Landing hand-off into the app

| # | Step | Expected |
|---|---|---|
| 1 | Open the landing build (with `NEXT_PUBLIC_APP_URL` pointing at the e2e app); in the hero's Write tab type two bars and press "Bars save karo". | The browser opens `<app>/sign-up?service=write&bars=…`. |
| 2 | Look at the address bar and the page. | The address is `/sign-up` with no query; the left panel shows the two bars, rhyme-marked, under "Your bars are waiting" (client FR-UI-21). |
| 3 | Sign up, open the verification link in the same tab, finish onboarding. | Onboarding ends in the studio's Write tab of a new song whose first verse holds exactly the two bars; the home lists that song. |
| 4 | Repeat from the Record tab with a BPM of 92. | The new song's brief has a target BPM of 92 to 92 and the studio opens on Record. |
| 5 | Check the server log captured in the run. | No line holds the bars' text (query strings are never logged). |

