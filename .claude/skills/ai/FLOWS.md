# AI: flows

Each flow lists API calls in the order the client makes them, with the journey that proves it.

## Brainstorm in chat — J-AI-01, E2E-01 step 6, E2E-07 steps 1–2
1. Open the studio: `GET /songs/{song_id}/chat/messages?limit=20` (history, newest first) and `GET /ai/usage` (budget meter).
2. Send: `POST /songs/{song_id}/chat/messages` → `start`, `delta`…, `done`.
3. Scroll up: `GET /songs/{song_id}/chat/messages?cursor=…`.
4. Reload: step 1 again; the conversation is restored in order.

## Hook from chat into the song — J-AI-02, E2E-01 step 7
1. `POST /songs/{song_id}/chat/messages` asking for hook ideas → `drafting`, `suggestion`, `done`.
2. `GET /songs/{song_id}/suggestions/{suggestion_id}` when the card is expanded.
3. `POST /songs/{song_id}/suggestions/{suggestion_id}/accept` with `direction_index` and `expected_revision` → `{ suggestion, draft }`; the editor shows the hook section.

## Stop and retry — J-AI-03, J-AI-04
1. `POST /songs/{song_id}/chat/messages`; while streaming, `POST /songs/{song_id}/chat/stop` (or close the stream) → `done` with `stopped`.
2. `POST /songs/{song_id}/chat/retry` with the latest assistant `message_id` → a new stream; the old reply is superseded.

## Long conversation — J-AI-06
1. Many `POST /songs/{song_id}/chat/messages`; past the threshold the server queues `ai_chat_summary`.
2. The next send carries the summary and recent messages; `notice` `summary_used` when it applies.

## Bar tool, compare, decide — J-AI-08, J-AI-10, E2E-01 step 9, E2E-08 steps 1–4
1. Autosave flushes (songs), then `POST /songs/{song_id}/suggestions` with `tool`, `target`, `options` → 201 with `Location`.
2. `POST …/{suggestion_id}/reject` with an optional `reason` for a direction set the artist dislikes.
3. `POST /songs/{song_id}/suggestions` again with `avoid_suggestion_id` (More options).
4. `POST …/{suggestion_id}/accept` with `edited_lines` and `expected_revision` → status `edited`.
5. Editor undo writes the original back through songs autosave; the suggestion stays `edited`.

## Forced rhyme repaired — J-AI-09
1. `POST /songs/{song_id}/suggestions` (`rewrite`, keep end rhyme); the server's repair round runs inside the same request; the response's directions carry passing checks or `not_a_rhyme` flags.

## Target flow — J-AI-24
1. `POST /songs/{song_id}/suggestions` (`rewrite` with `options.flow`, for example `pattern: "double_time"`); the prompt states the target, the engine's `flow_target` check runs, one repair round follows a miss, and a direction still off carries `flow_missed`. A `syllables_per_beat` of 7 → 400.

## Conflict on accept — J-AI-11, E2E-08 step 5
1. Another tab edits the target bar (songs autosave).
2. `POST …/{suggestion_id}/accept` with the old revision → 409 `revision_conflict`; after loading the latest draft and accepting again → 409 `draft_target_changed` if the bar text changed; a change past the draft bounds → 409 `draft_limit_reached`.
3. `POST /songs/{song_id}/suggestions` on a deleted bar → 409 `target_not_found`.

## Every tool — J-AI-12, E2E-08 step 1
1. `POST /songs/{song_id}/suggestions` for each of `rewrite`, `punchline`, `metaphor`, `continue`, `hook`, `chorus`, `bridge`, `titles`, `concept`, `structure`, `feedback`, `flow_feedback`.
2. Accept `titles`, `concept`, `structure`, `continue`, `chorus` → title, brief, sections and bars change as spec §7.5 says.
3. `GET /songs/{song_id}/suggestions?kind=feedback` → `info` report; its child suggestions accept like rewrites.
4. A `feedback` run on bars holding words such as `chain` or `sun` returns `wordplay` notes on those bars with child rewrites; a note on a word absent from the draft is dropped (J-AI-25).

## Rhyme phrases — J-AI-17, E2E-01 step 10
1. The finder shows local engine results first.
2. "More with AI": `POST /ai/rhymes` with `query`, `filter`, `song_id` → engine-ranked phrases.

## Budget, limits and failures — J-AI-13, J-AI-14, J-AI-15, J-AI-16, J-AI-22, E2E-07 steps 3–4
1. Any AI call over the cap → 429 `ai_budget_exceeded` with `Retry-After`; `GET /ai/usage` shows the reset time.
2. Monthly ceiling → 503 `ai_paused` on every AI route.
3. Over the rate limit → 429 `rate_limited`.
4. Claude slow or down → 503 `ai_unavailable` before the stream, or `error` event during it; refusal → 422 or `error` `ai_refused`; output failing its schema twice → 502 `ai_invalid_output`; restart → `error` `server_restarting`.

## Clear conversation — J-AI-23
1. `DELETE /songs/{song_id}/chat/messages` → 204; `GET /songs/{song_id}/suggestions` still lists the suggestions.

## Other modules — J-AI-18, J-AI-19, J-AI-20
1. Beats calls `rank_beats` with its top 20 beats (`POST /songs/{song_id}/beat-matches/ai-rank`); mix's `mix_feedback` job calls `mix_advice`.
2. Analysis enqueues `delivery_feedback`; ai's handler calls `analysis.build_feedback_digest`, then `delivery_feedback`, then `analysis.save_feedback`.
3. Songs history calls `list_suggestions_for_song` with `before` and `limit`; dashboard calls `count_kept_suggestions_for_user` and `list_recent_kept_suggestions_for_user`.
4. Song deletion (songs' `purge_song` job) calls `delete_all_for_song`; account deletion calls `delete_all_for_user`.

## Privacy — J-AI-21
1. A chat turn and a tool run with sentinel lyric text; captured logs hold none of it, and the captured prompt holds the artist name but no email or account id.
