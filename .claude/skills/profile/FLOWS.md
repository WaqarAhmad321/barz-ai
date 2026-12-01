# Profile: journeys

Each flow lists the calls in the order the client makes them, and the journey test that proves it.

## Onboarding (J-PROF-01)

1. After verifying, `GET /me` shows `profile.artist_name: null` and `onboarding_completed: false`; the guard opens `/onboarding`.
2. Steps (1 artist name, 2 languages and genres, 3 picture and bio) keep answers in `sessionStorage`. Picking a picture calls `PUT /me/avatar` at once → 200 with `avatar_url`.
3. Finish sends one `PATCH /me/profile` with `artist_name`, `languages`, `genres`, custom entries and `bio` → 200.
4. The client sets the profile cache and invalidates `session`; `GET /me` shows the name and `onboarding_completed: true`. With a landing hand-off it then makes the first song (`POST /songs`, `PUT /songs/{id}/draft` with `base_revision: 0`) and opens the tab `service` names; otherwise it opens the studio home. If the song can't be made, a toast says so and the artist lands on the home with the hand-off kept.
5. "Skip" on step 3 finishes with the same PATCH minus `bio`.

## Edit the profile (J-PROF-02)

1. `/profile` loads `GET /me/profile` → 200.
2. Save sends only the changed fields with `PATCH /me/profile` → 200 with the saved profile, or 400 with `errors` mapped to inputs.
3. A reload shows the saved values.

## Set, replace and remove the picture (J-PROF-03)

1. `PUT /me/avatar` (multipart `file`) → 200 with a new `avatar_url`; the old picture's URL answers 404.
2. Errors: 413 `file_too_large` or `quota_exceeded`, 415 `unsupported_image_format`, 400 `image_too_small` or `image_unreadable`, 429.
3. `DELETE /me/avatar` → 204; the shell falls back to initials.

## Two artists (J-PROF-04)

1. Artist B's `GET /me/profile` shows only B's data; B's request for A's picture file → 404.

## The co-writer reads the profile (J-PROF-05)

1. An AI action calls `get_profile(user_id)` and uses the artist name, the languages in order and the genres (the bio and picture never go to Claude); defaults when nothing is saved.

## Account deletion (J-AUTH-09)

1. The `delete_account` job calls `delete_all_for_user`; the profile is gone and core deletes the picture file.

## Browser round trip (E2E-PROF-01)

1. Verified sign-up, onboarding with a picture, home shows the name and picture.
2. Edit the profile; a reload shows the saved values.
