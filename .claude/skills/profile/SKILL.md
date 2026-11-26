---
name: profile
description: BARZ AI artist profile. Artist name, bio, profile picture (sharp re-encode to a clean 512 px WebP), genres and languages from allowlists plus bounded custom entries, onboarding (done once an artist name exists), JSON Merge Patch updates, get_profile for the co-writer's prompts, and deletion with the account. Use when touching any file under the paths below.
paths:
  - "server/src/modules/profile/**"
  - "client/src/features/profile/**"
  - "shared/src/contracts/profile.ts"
  - "server/test/journeys/profile.*.test.ts"
  - "e2e/tests/e2e-prof-*.spec.ts"
---

# Profile

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/profile.md`.

## Invariants

- Every read and write filters on `user_id` from the session; no route takes a user id.
- `get_profile` and `GET /me/profile` return defaults when no document exists and never write; the first PATCH or picture upload upserts.
- Text is normalised (NFC, CRLF to LF, trim, collapsed spaces for names and custom entries) before validation, so the stored value is the checked value.
- Bidirectional overrides, isolates and invisible spacers are rejected; zero-width joiner and non-joiner are allowed (Urdu script, emoji).
- Lengths count code points, not UTF-16 units.
- A custom entry that matches a list entry by id or label becomes that id; duplicates are dropped after mapping.
- Merge patch: an absent field is unchanged, a list replaces the old one in full, `null` empties a list or the bio; `artist_name` can change but not be removed.
- The patch schema is strict: unknown fields, `user_id` and `avatar_file_id` are rejected.
- Onboarding is done exactly when `artist_name` is set (`profile.onboarding_completed` in `GET /me`); there is no stored flag. Steps: 1 artist name, 2 languages and genres, 3 picture and bio.
- A picture is never stored as uploaded: `sharp` decodes with `limitInputPixels` 25 MP, rotates from EXIF, crops to 512 × 512 and writes WebP with metadata stripped.
- Replacing a picture sets the new id with `returnDocument: "before"` and deletes the file it replaced; if that update fails, the new file is deleted.
- The co-writer may receive the artist name, `languages`, `custom_languages`, `genres` and `custom_genres`; never the bio or picture.
- `LANGUAGES` ids equal songs' `SONG_LANGUAGES` (`roman_urdu`, `english`, `punjabi`, `urdu`); Pashto, Sindhi, Saraiki and Balochi are custom entries (at most 2).
- Genre and language ids are stable and only ever added to.

## Settled decisions

| Decision | Why |
|---|---|
| Allowlists plus at most 3 custom genres and 2 custom languages | Clean data for the AI and filters, room for the scene's own words |
| Language order is preference; the first is primary | The co-writer matches the main language of the mix |
| Re-encode every picture with `sharp` | Strips GPS and other metadata, defeats polyglot files, keeps files tiny |
| Process the picture in the request, not a job | At most 5 MiB and 25 MP; the artist sees the result at once |
| Last write wins per field, no revision | One person edits one profile |
| Onboarding answers kept in `sessionStorage` until Finish | One PATCH; the guard's "has an artist name" rule stays exact |
| Bio and picture never reach prompts; the name may | Privacy and a smaller prompt-injection surface |

## Read next

| Need | File |
|---|---|
| Requirements, lists, limits, journeys | `docs/specs/profile.md` |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Uploads, quota, file streaming | `docs/specs/core.md` FR-CORE-09 to FR-CORE-12 |
| Client guard and routes | `docs/specs/client.md` FR-UI-01, FR-UI-03 |
| Generated API and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server test profile          # J-PROF-* journeys and text-rule unit tests
pnpm --filter @barz/client test features/profile # onboarding wizard, profile form, avatar picker
pnpm e2e --grep E2E-PROF                         # browser journey on the running stack
pnpm check                                       # everything, before done
```
