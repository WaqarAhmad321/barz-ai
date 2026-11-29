# Profile: edges to other modules

- profile → core files: `files.receive_upload(req, "avatar")` (5 MiB, JPEG/PNG/WebP by magic bytes), `files.store_buffer(user_id, "avatar", webp, meta)` (quota and record), `files.delete_file_for_owner` for the replaced picture.
- profile → core rate limits: `rate_limit` with the `avatar_upload` policy (20 per hour per user).
- profile → core guard: all routes sit behind `require_verified_user`, mounted by core.
- profiles.avatar_file_id → core `files`: a record of kind `avatar` owned by the same user; streamed only through `GET /files/{file_id}`.
- auth → profile: `get_profile(user_id)` for the `GET /me` summary (`artist_name`, `avatar_url`, `onboarding_completed`).
- auth → profile: `delete_all_for_user(user_id)` first in the account-deletion cascade; core removes the picture file afterwards.
- ai → profile: `get_profile(user_id)` for the artist name, `languages`, `custom_languages`, `genres`, `custom_genres` (never bio or picture); labels from `GENRES` and `LANGUAGES` in `contracts/profile.ts`; custom entries go into prompts only as quoted data.
- client guard → profile: a verified artist whose `GET /me` shows `profile.onboarding_completed: false` is sent to `/onboarding`.
- client → profile: a profile save sets the `profile` query data and invalidates the `session` root; a picture upload or removal does the same (`docs/specs/client.md` FR-UI-06).
- client → songs: onboarding Finish creates the first song from the landing hand-off with `POST /songs` and `PUT /songs/{id}/draft` (contracts from `@barz/shared`; no import from the songs feature).
- dashboard → profile: none directly; the greeting uses the artist name from `GET /me`.
- songs → profile: none; `LANGUAGES` ids equal songs' `SONG_LANGUAGES`; a new song's default language mix is set by songs.
- shared contracts ← profile: `contracts/profile.ts` exports the profile schemas, bounds, `GENRES` and `LANGUAGES`.
- mix → profile: `get_profile(user_id)` for the artist name in export tags.
