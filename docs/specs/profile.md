# Profile

## 1. Purpose and scope

Profile holds who the artist is: their artist name, a short bio, a profile picture, and the genres and languages they write in. A new artist fills it in during onboarding right after verifying their email and can change it any time. The co-writer reads the languages and genres so its suggestions match how the artist actually writes. It covers PRD §5 A (artist profile), §6 step 1, and supports §4.1 A and §7 (multilingual, code-switching).

Out of scope: public profile pages, followers and sharing (PRD §9), and the account email and password (auth).

## 2. Requirements

**FR-PROF-01 Read the profile.** The artist sees their profile; a new artist sees empty defaults. (PRD §5 A)
- Given a user who never saved a profile, when reading it, then 200 with `artist_name: null`, `bio: ""`, empty genre and language lists and `avatar_url: null`, and no document is written.
- Given no session, then 401 `unauthenticated`; given an unverified email, then 403 `email_not_verified` (core mounts auth's guard).

**FR-PROF-02 Update the profile.** The artist edits fields with JSON Merge Patch; what is saved is what is shown back. (PRD §5 A)
- Given a patch with only `bio`, then only the bio changes.
- Given `bio: null`, then the bio becomes `""`.
- Given a list field, then the new list replaces the old one in full; `null` empties it.
- Given `artist_name: null` or a name that is empty after trimming, then 400 `validation_failed` with `errors.artist_name` (a name, once set, can be changed but not removed).
- Given an artist name over 40 characters, a bio over 500 characters or with more than 12 line breaks, or text containing control characters, bidirectional override or isolate characters (U+202A–U+202E, U+2066–U+2069) or invisible spacers (U+200B, U+2060, U+FEFF), then 400 `validation_failed` with the field's error.
- Given an Urdu-script artist name containing a zero-width non-joiner (U+200C), then it is accepted, since Urdu script needs it.
- Given an unknown field, then 400 `validation_failed`.
- Given the response, then it equals a following GET.

**FR-PROF-03 Genres.** The artist picks genres from a list and may add up to three of their own. (PRD §5 A, §4.6)
- Given `genres` with ids from the list in §7, then they are saved in the given order.
- Given an unknown id or the same id twice, then 400 `validation_failed`.
- Given `custom_genres: ["  qawwali   trap "]`, then it is saved as `"qawwali trap"` (NFC, trimmed, inner spaces collapsed).
- Given a custom entry that matches a list entry by id or label, ignoring case, spaces and hyphens (`"Boom-Bap"`), then it is saved as the id `boom_bap` in `genres`, and duplicates that result are dropped.
- Given more than 3 custom entries, an entry under 2 or over 30 characters, an entry with characters other than letters, marks, digits, spaces and `- & ' .`, or more than 8 genres in total, then 400 `validation_failed`.

**FR-PROF-04 Languages.** The artist picks the languages they write in, first one primary, and may add up to two of their own. (PRD §4.1 A, §5 A)
- Given `languages: ["roman_urdu", "english", "punjabi"]`, then they are saved in that order and the first is the primary. The list ids are songs' `SONG_LANGUAGES` (`roman_urdu`, `english`, `punjabi`, `urdu`), the languages the lyric engine and the co-writer handle; any other language the artist writes in (Pashto, Sindhi, Saraiki, Balochi) is a custom entry.
- Given more than 2 custom entries or more than 6 languages in total, then 400 `validation_failed`; custom entries follow the genre text rules and map to list ids the same way (`"Roman Urdu"` → `roman_urdu`, `"Urdu script"` → `urdu`).

**FR-PROF-05 Onboarding.** Onboarding is done once the profile has an artist name; the client guard sends a verified artist without one to `/onboarding`. (PRD §6 step 1, `docs/specs/client.md` FR-UI-03)
- Given Finish in the wizard, then one PATCH saves the name, languages, genres and bio together, and `GET /me` then shows `profile.artist_name` and `onboarding_completed: true`; the client then goes to the studio home, or to the first song made from a landing hand-off (client FR-UI-21).
- Given a reload mid-wizard, then the wizard restores its answers from `sessionStorage` (nothing is saved to the server before Finish except a picture).
- Given a picture uploaded during onboarding, then the profile document exists with `artist_name: null` until Finish, and the artist is still in onboarding.

**FR-PROF-06 Upload a picture.** The artist sets a profile picture; the server stores a clean, square, small copy. (PRD §5 A)
- Given a JPEG, PNG or WebP of at most 5 MiB and at least 128 × 128 px, then 200 with the profile and a new `avatar_url`; the stored file is a 512 × 512 WebP with all metadata (EXIF, GPS, XMP, comments) removed, rotated upright from its EXIF orientation and centre-cropped on the area of most interest.
- Given an animated PNG or WebP, then the first frame is used.
- Given a file over 5 MiB, then 413 `file_too_large`; given a GIF, HEIC, SVG or any other type by its bytes, then 415 `unsupported_image_format`; given an image under 128 px on either side, then 400 `image_too_small`; given bytes that sniff as an image but don't decode, or an image over 25 megapixels, then 400 `image_unreadable`.
- Given an existing picture, when a new one is saved, then the profile points to the new file and the old file is deleted (record and disk).
- Given 20 uploads within an hour, then the 21st is 429 `rate_limited`.
- Given the user is at their storage quota, then 413 `quota_exceeded` (core).

**FR-PROF-07 Remove the picture.** The artist removes their picture.
- Given a picture, then 204, `avatar_url` becomes null and the file is deleted; given none, then 204.

**FR-PROF-08 Profile for the co-writer.** Other modules read the profile through `get_profile(user_id)`. (PRD §7)
- Given a user without a profile document, then `get_profile` returns the defaults of FR-PROF-01.
- Given the ai module building a prompt, then it uses `artist_name`, `languages`, `custom_languages`, `genres` and `custom_genres`; the bio and picture never go to Claude. The artist name is sent because rappers write their name into bars and it is the public persona they chose (ai §8, J-AI-21).
- Given empty `languages`, then the ai module assumes Roman Urdu first and English second (ADR 0005).

**FR-PROF-09 Deletion with the account.** `delete_all_for_user(user_id)` removes the profile; core removes the picture file in the same cascade.
- Given account deletion, then the profile document is gone and `get_profile` returns defaults.
- Given it runs twice, then the second run succeeds and changes nothing.

## 3. Screens and interactions

Pages live in `client/src/features/profile/routes/`; the client foundation's router maps them.

- **Onboarding** (`/onboarding`), three steps with a progress indicator; answers live in `sessionStorage` until Finish.
  1. *Your artist name*: one text field (required, counter to 40). Next is disabled until it has text.
  2. *How you write*: language chips (Roman Urdu and English pre-selected; the first chip is marked "Primary"; arrow keys and drag reorder), then genre chips, then "Add your own" inputs for custom genres and languages with inline limits. A note says: "The co-writer uses this to match your mix of languages and your style."
  3. *Picture and bio* (optional): avatar picker (uploads on pick) and bio field; "Skip" and "Finish". Finish sends the PATCH and goes to the studio home.
- **Profile** (`/profile`): the same fields in one form with Save (enabled when changed) and a leave-page guard for unsaved changes; the avatar picker sits on top.
- **Avatar picker**: click or drop a file, or press Enter on the focused control; shows a local preview and upload progress, then the server's version. Messages: "Pictures must be JPG, PNG or WebP" (415), "Pictures can be up to 5 MB" (413 `file_too_large`), "Use a picture at least 128 × 128 pixels" (400 `image_too_small`), "We couldn't read that image" (400 `image_unreadable`), "Your storage is full" (413 `quota_exceeded`). "Remove picture" asks for confirmation.
- **App shell**: the avatar (or initials from the artist name) and the artist name come from `GET /me`.
- States: loading skeletons, field errors under inputs from the problem's `errors`, retry on load failure, success toasts. Chips are toggle buttons with `aria-pressed`; counters are announced politely.

## 4. API

All under `/api/v1`, all for a signed-in, verified user (403 `email_not_verified` otherwise, from core's global guard). Shapes are in `shared/src/contracts/profile.ts`, which also exports the `GENRES` and `LANGUAGES` lists with labels (`LANGUAGES` carries the ids of `SONG_LANGUAGES` from `contracts/songs.ts`).

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/me/profile` | Read my profile | 200 | 401, 403 `email_not_verified` |
| PATCH | `/me/profile` | Update fields (merge patch) | 200 | 400 `validation_failed`, 401, 403, 415 `unsupported_media_type` |
| PUT | `/me/avatar` | Upload or replace my picture (multipart `file`) | 200 | 400 `upload_missing`, `image_too_small`, `image_unreadable`, 401, 403, 413 `file_too_large`, `quota_exceeded`, 415 `unsupported_image_format`, 429 `rate_limited` |
| DELETE | `/me/avatar` | Remove my picture | 204 | 401, 403 |

The profile response: `artist_name`, `bio`, `genres`, `custom_genres`, `languages`, `custom_languages`, `avatar_url` (`/api/v1/files/{file_id}` or null), `updated_at`.

## 5. Data

**profiles** (one per user, created by the first PATCH or picture upload with an upsert)
- `user_id` ObjectId, required. `artist_name` string 1–40 or null. `bio` string ≤ 500, default `""`. `genres` array of genre ids, unique. `custom_genres` array ≤ 3 of strings 2–30. `languages` array of language ids, unique, ordered. `custom_languages` array ≤ 2 of strings 2–30. Totals: genres ≤ 8, languages ≤ 6. `avatar_file_id` ObjectId or null (a core `files` record of kind `avatar`). `created_at`, `updated_at`.
- Indexes: `{ user_id: 1 }` unique (every read and write, upsert).
- Lengths count Unicode code points after NFC. The Mongoose schema repeats the bounds; the Zod contract is checked first.
- Deletion: by `delete_all_for_user` at account deletion; the picture file by core's file cleanup.

## 6. Jobs and integrations

- No background jobs: picture processing (at most 5 MiB and 25 megapixels) runs in the request with `sharp`.
- Core: `files.receive_upload(req, "avatar")` (size cap, magic bytes), `files.store_buffer(user_id, "avatar", webp, { mime: "image/webp", ext: "webp" })` (quota, record), `files.delete_file_for_owner` for the old picture, `rate_limit` for uploads.
- Read by: auth (`GET /me` summary), ai (`get_profile` for prompts).

## 7. Rules and edge cases

1. **Genre list** (id → label): `desi_hip_hop` Desi hip-hop, `boom_bap` Boom bap, `trap` Trap, `drill` Drill, `old_school` Old school, `conscious` Conscious, `lofi` Lo-fi, `rnb` R&B, `pop_rap` Pop rap, `emo_rap` Emo rap, `grime` Grime, `punjabi_rap` Punjabi rap, `sufi_fusion` Sufi fusion, `experimental` Experimental.
2. **Language list** (id → label): `roman_urdu` Roman Urdu, `english` English, `punjabi` Punjabi, `urdu` Urdu (script). These are songs' `SONG_LANGUAGES`, so a song's language mix and the profile use the same ids; other languages are custom entries.
3. Ids are stable; labels may change. The lists live in `shared/src/contracts/profile.ts` and grow only by adding ids.
4. Text normalisation for every text field: NFC, CRLF to LF, trim; names and custom entries also collapse inner whitespace. Validation runs after normalisation, so the stored value is the one checked.
5. Zero-width joiner and non-joiner are allowed (Urdu script, emoji sequences); bidirectional overrides and isolates are not, so a name can't display reversed or spoofed.
6. Custom entries compare case-insensitively on the normalised text; the first spelling sent is kept.
7. Two tabs saving at once: each patch sets only its own fields, so the last write wins per field. A one-person profile needs no revision check.
8. Picture replace sets the new file id with `returnDocument: "before"` and deletes the file it replaced, so two parallel uploads end with one picture and no orphan.
9. If saving the new picture id fails after the file is stored, the new file is deleted before the error is answered.
10. The picture is processed from core's temp file and never stored in its original form; the temp file is deleted in every outcome.
11. A picture whose file record is gone reads as `avatar_url: null`.
12. The profile never changes existing songs; the co-writer reads the current profile each time it builds a prompt.

## 8. Security and limits

- Every read and write filters on `user_id` from the session; no path takes another user's id.
- Picture limits: 5 MiB upload, JPEG/PNG/WebP by magic bytes, 128 px minimum side, 25 megapixel decode limit (`sharp` `limitInputPixels`), output 512 × 512 WebP with metadata stripped. Re-encoding also neutralises files that hide other content inside an image.
- The picture is served only to its owner through core's `/files/{file_id}`; there are no public profiles in this release.
- Upload rate limit `avatar_upload`: 20 per hour per user.
- Text renders as text in the client, never as HTML.
- Only the artist name and the language and genre fields reach Claude, as quoted data inside the ai module's prompt, bounded by the limits here.
- Never logged: artist name, bio, custom entries.

## 9. Verification

Journeys (`server/test/journeys/profile.*.test.ts`), with a verified user unless stated:

- **J-PROF-01 Onboarding.** Sign up, verify → GET `/me/profile` → defaults and GET `/me` → `artist_name: null`; one PATCH with name, languages, genres, a custom genre and a bio → 200 and the GET matches; GET `/me` → the name; `artist_name: null` → 400; `artist_name: "   "` → 400. Unverified → 403; anonymous → 401.
- **J-PROF-02 Validation and merge patch.** Unknown genre → 400 with `errors["genres.0"]`; repeated id → 400; nine genres → 400; a 31-character custom entry → 400; `"Boom-Bap"` custom → saved as `boom_bap`; name with U+202E → 400; Urdu-script name with U+200C → 200; `bio: null` → `""`; a patch without `genres` leaves them; unknown field → 400. No 5xx.
- **J-PROF-03 Picture.** Upload a 1024 × 768 JPEG carrying EXIF GPS → 200; GET the file → `image/webp`, 512 × 512, no EXIF; replace with a PNG → new URL, the old file → 404 and gone from disk; PDF bytes named `.png` → 415 `unsupported_image_format`; 6 MiB → 413; 64 × 64 → 400 `image_too_small`; truncated JPEG → 400 `image_unreadable`; a 6000 × 6000 single-colour PNG (under 5 MiB, over 25 megapixels) → 400 `image_unreadable`; DELETE → 204 and `avatar_url: null`; DELETE again → 204. 21st upload in an hour → 429. Unverified → 403; anonymous → 401.
- **J-PROF-04 Isolation.** Users A and B each save a profile and picture; B's GET shows only B's data; B's GET of A's picture file → 404; A's data is unchanged after B's writes.
- **J-PROF-05 Read for the co-writer.** `get_profile` for a user with no document → defaults; after a PATCH → the saved values; after account deletion (J-AUTH-09) → defaults.

Unit tests: text normalisation and forbidden characters, custom-entry mapping and dedupe, totals, merge patch to `$set`/`$unset`.

Browser journey **E2E-PROF-01** (`e2e/tests/e2e-prof-01-profile.spec.ts`): verified sign-up → onboarding with a picture → home shows the name and picture; edit the profile; reload shows the saved values.

## 10. Open questions

- **Genre list.** The genre list in §7 is a starting set for the Pakistani scene. Confirm it or name additions; artists can add their own either way, and ids can be added later without a migration. The language list follows `SONG_LANGUAGES` and grows only when the lyric engine and the co-writer handle a new language.
