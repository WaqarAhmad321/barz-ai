# Profile: how it works

## What it does

Profile is the artist's own card: the name they perform under, a short bio, a picture, the genres they make and the languages they write in. A new artist fills it in once, right after verifying their email, and can edit it any time. Its most useful job is quiet: the co-writer reads the languages, genres and the artist name so a Roman Urdu and English drill writer gets suggestions in that mix and style.

## Who uses it

Artists, on the onboarding wizard and the profile page. Auth, which puts the name, picture and `onboarding_completed` into the `GET /me` profile summary for the app shell and the client's route guard. The ai module, which reads the artist name, languages and genres when it builds a prompt.

## How it works

```mermaid
flowchart LR
  U[Artist] -->|PATCH /me/profile| V[Zod contract + text rules]
  V --> N[normalise, map custom to list ids]
  N --> DB[(profiles)]
  U -->|PUT /me/avatar| UP[core receive_upload: 5 MiB, magic bytes]
  UP --> SH[sharp: decode ≤25 MP, rotate, crop 512, WebP, no metadata]
  SH --> ST[core store_buffer: quota, file record]
  ST --> DB
  DB -->|get_profile| AI[ai module prompts]
  DB -->|summary| ME[GET /me]
```

1. **Reading** returns the saved profile, or empty defaults if the artist never saved one. Reading never creates a document.
2. **Editing** uses JSON Merge Patch: only the fields sent change, lists are replaced whole, and `null` clears the bio or a list. Every text field is normalised first (Unicode NFC, trimmed, spaces collapsed) and then checked, so what is saved is exactly what passed the check and what comes back.
3. **Genres and languages** come from fixed lists with stable ids; the language ids (`roman_urdu`, `english`, `punjabi`, `urdu`) equal songs' `SONG_LANGUAGES`, and other languages (Pashto, Sindhi, Saraiki, Balochi) are custom entries. Artists can add a few of their own; if one matches a list entry ("Boom-Bap"), it is stored as that entry. Language order matters: the first one is the primary language.
4. **Onboarding** is three steps in the browser: 1 artist name, 2 languages and genres, 3 picture and bio. Nothing is sent until Finish, except a picture, so the rule "onboarding is done when the profile has an artist name" (`onboarding_completed` in `GET /me`) stays exact. Finish goes home, or to the song made from the landing hand-off.
5. **Pictures** pass core's upload checks, then `sharp` decodes them with a pixel limit, turns them upright, crops a 512-pixel square around the most interesting area, and saves a WebP with every bit of metadata removed. The original is never kept. The new picture replaces the old one, and the old file is deleted.
6. **The co-writer** may get the artist name, languages and genres (custom ones included). The bio and the picture never go to Claude.

## Data it keeps

One `profiles` document per artist: name, bio, genre and language ids, custom entries, the picture's file id and timestamps. The picture bytes live in core's storage as a `files` record of kind `avatar`. Exact fields are in [SCHEMA.md](SCHEMA.md); bounds are in [the spec](../../../docs/specs/profile.md).

## Connections

See [INTERLINKING.md](INTERLINKING.md): core for uploads, quota, storage and streaming; auth for the `GET /me` summary and account deletion; ai for prompts; the client guard for onboarding.

## Key decisions

- Re-encoding every picture strips location data a phone photo may carry and removes anything hidden inside the file.
- Lists plus a few custom entries keep the data clean enough for the AI while letting artists name their own sound.
- A profile has one editor, so the last save wins per field and no revision check is needed.
- The bio and picture stay out of prompts, which protects privacy and keeps long artist-written text from steering the model; the name, languages and genres reach it only as quoted data.

## Rules and limits

- Artist name 1–40 characters; bio up to 500 characters and 12 line breaks.
- Up to 8 genres (3 custom) and 6 languages (2 custom); custom entries 2–30 characters of letters, marks, digits, spaces and `- & ' .`.
- Pictures: JPEG, PNG or WebP by content, up to 5 MiB, at least 128 × 128 px, at most 25 megapixels, 20 uploads an hour.
- Right-to-left override characters are refused so a name can't be shown reversed; the joiners Urdu script needs are allowed.

## How it is tested

Journeys `J-PROF-01` to `J-PROF-05` and the browser journey `E2E-PROF-01` run the real endpoints against a real MongoDB replica set: onboarding, validation and merge-patch rules, the picture pipeline with generated images (including one carrying GPS metadata, an undersized one, a truncated one and an oversized-pixel one), isolation between two artists, and the read the co-writer uses. Account deletion is covered by `J-AUTH-09`. Unit tests cover normalisation, forbidden characters and custom-entry mapping. See [FLOWS.md](FLOWS.md).

## Where the code lives

- `server/src/modules/profile/`: routes, controller, service, avatar processing, repository, model, DTO.
- `client/src/features/profile/`: `routes/` (onboarding wizard, profile page), `components/` (avatar picker, language and genre pickers, custom entries, field groups), `api/` (fetchers, the `["profile", "me"]` key, `useSaveProfile`), `lib/` (form schema and patch, server-error mapping, onboarding draft, first song from the landing hand-off).
- `e2e/tests/e2e-prof-01-*.spec.ts`: the browser journey.
- `shared/src/contracts/profile.ts`: schemas, bounds, and the `GENRES` and `LANGUAGES` lists.
