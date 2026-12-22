# Mix: behaviour spec

## 1. Purpose and scope

The mix module is the studio engineer. It turns a rapper's raw takes and a beat into a finished song: it cleans and shapes each vocal through an enhancement chain, places and balances the takes (main, doubles, ad-libs) over the beat, masters the result to a loudness target, lets the artist compare before and after at matched loudness, exports WAV and MP3, and explains in plain words what it measured, what it did and what to try next. A take recorded on a cheap mic in an untreated room comes out clearly cleaner, and the mix sits on the beat.

Covers PRD §4.4 (connecting recordings to the song), §4.5 (recording feedback, now with engineering), §4.6 (song development) and §9 "vocal effects and basic mixing assistance", which is in scope and goes beyond basic: real noise reduction, split-band de-essing, plosive, hum and breath control, serial and parallel compression, oversampled saturation, doubling, tempo-synced sends, vocal-aware ducking, automatic gain staging and loudness-targeted mastering.

Out of scope: recording and take management (recordings), delivery and timing feedback (analysis), pitch correction and time-stretching, comping parts of several takes into one, automation lanes (levels that change over time), third-party plugins, real-time processing in the browser, distribution.

Words used here, beyond `docs/specs/README.md`: a **stem** is one track's processed vocal (the chain's output, before level, pan and sends); a **preview** is a render of a selected range; a **plan** is the fully resolved list of inputs and parameters a render runs; **bypass** is the same render with all engineering off, used as the "before" side.

## 2. Requirements

### FR-MIX-01 Create a mix for a song
One mix per song, holding the beat track and up to 24 vocal tracks, created with automatic settings. (PRD §4.6, §9)
- Given a song with a beat and takes, when the owner creates the mix without `take_ids`, then it holds the song's beat and one take of each role (main, double, ad-lib): the starred ready take, else the newest ready one, else one still processing, never a failed one, each with its role's preset and auto-engineered settings, and answers 201 with `Location`.
- Given `take_ids`, when the mix is created, then exactly those takes become tracks, in the given order.
- Given a song with no beat and no takes, when the mix is created, then the answer is 409 `nothing_to_mix`.
- Given an existing mix, when it is created again, then the answer is 409 `mix_exists`.
- Given a new mix, when it is created, then a full stem render is queued for every track, so the first full mix is fast.

### FR-MIX-02 Vocal enhancement chain
Every vocal track runs the same chain of named stages, each with bounded real parameters and its own bypass. The clean-up stages and the rider keep their place; the tone and dynamics stages run in the track's `stage_order` (FR-MIX-25). (PRD §9)
- Given any track, when its plan is resolved (by the audio service's `/v1/dsp/plan`), then the stages run in the order of §6.1 and every parameter is inside the bounds of §6.1 (`audio/app/dsp/models.py`, mirrored in `shared/src/contracts/mix.ts`).
- Given a stage bypass, when the stem renders, then the output is identical to the chain without that stage. The safety limiter can't be bypassed; only its ceiling changes.
- Given a stem, when it renders, then its sample peak is at or below the output ceiling (default −1.0 dBFS).

### FR-MIX-03 Noise reduction from detected silence
The chain removes steady room and mic noise using a noise profile taken from the take's own quiet parts. (PRD §9)
- Given a take with at least 0.5 s of quiet audio, when it renders with denoise on, then the noise profile comes from those quiet frames of the whole take, and the noise level in non-vocal frames drops by at least 10 dB, while the vocal level changes by at most 1.5 dB.
- Given a take with less than 0.5 s of quiet audio, when it renders, then the chain uses non-stationary reduction at 70% of the set amount and records the action `denoise_fallback`.
- Given any amount, when it is set, then the reduction never exceeds 90% (`prop_decrease ≤ 0.9`), which avoids the "underwater" sound of full gating.

### FR-MIX-04 Split-band de-essing
Harsh "s", "sh" and "ch" sounds are reduced in their own frequency band only, without dipping the rest of the voice. (PRD §9)
- Given a sibilant test signal, when the de-esser runs at default settings, then the energy in its band drops by at least 6 dB, and the energy from 300 Hz to 3 kHz changes by at most 0.5 dB.
- Given a signal with no sibilance above the threshold, when the de-esser runs, then the output equals the input within −100 dB.
- Given the take's measured sibilance peak frequency, when auto runs, then the band is centred on it (§6.3).

### FR-MIX-05 Plosive, hum and breath control
The chain softens "p" and "b" pops, notches out mains hum, and turns breaths down instead of cutting them. (PRD §9)
- Given low-frequency pops that have been through the high-pass (thumps or turbulence before the vowel they release into), when plosive control runs at depth 10 dB, then energy under 160 Hz in the pops drops by at least 6 dB at the stage, with the 70 Hz auto high-pass and with the Trap preset's 90 Hz, and the pops stay lower at the chain's output; steady voiced content between pops changes by at most 0.5 dB.
- Given a pop-free close-mic vowel (harmonics falling as 1/k^1.5 or 1/k^2, so the fundamental dominates) at f0 85, 95 or 110 Hz with the 70 Hz auto high-pass, when plosive control runs, then energy under 160 Hz changes by at most 0.5 dB. The same holds for deep syllabic rap, short shouts between silences, syllables crossing 160 Hz and vibrato across it.
- Given analysis that finds hum at 50 Hz (the Pakistani mains frequency) or 60 Hz, when the chain runs, then notches at the fundamental and its next three harmonics cut each by at least 20 dB, and a 1 kHz tone changes by at most 0.5 dB.
- Given breath regions from analysis, when breath control is on, then each breath is lowered by the set depth (default 6 dB) with 15 ms fades, and audio outside the breaths is unchanged.

### FR-MIX-06 Dynamics, tone, saturation and doubling
Serial compression, optional parallel compression, tone EQ, oversampled saturation and a doubler give the vocal its weight, presence and width. (PRD §9)
- Given a 1 kHz tone at −10 dBFS, a −20 dB threshold and a 4:1 ratio, when the peak compressor runs with zero makeup, then the steady output is −17.5 ±0.5 dBFS.
- Given any chain, when the dynamics run, then explicit makeup gain is applied (JUCE's compressor has none).
- Given saturation mix 0, when it runs, then the output equals the input within −100 dB. Given drive 6 dB on a −30 dBFS tone, then the level changes by at most 0.1 dB (unity small-signal gain). Given drive 12 dB on a 15 kHz tone at 48 kHz, then aliased energy stays below −70 dB relative to the tone.
- Given the doubler on a mono stem, when it runs, then the stem becomes stereo with L/R correlation between 0.3 and 0.95, and the mono sum stays within 1.5 dB of the input level.

### FR-MIX-07 Style presets
Presets are data that set every stage for a sound, per role. (PRD §9)
- Given the presets list, when it is read, then it holds the song styles Clean, Trap, Drill, Boom-bap and Lo-fi (each with main, double and ad-lib variants) and the track presets Phone/Radio and Ad-lib hype, each with a name, a one-line description and its macro defaults.
- Given a song style change, when the mix is saved, then every track that follows the song style gets that style's variant for its role, and tracks with their own preset keep it.
- Given a new ad-lib track, when it is added, then it uses Ad-lib hype by default.

### FR-MIX-08 Macro controls
Eight macro knobs (Clean, Presence, Warmth, Air, De-ess, Space, Punch, Thicken) each move real stage parameters by documented amounts. (PRD §9)
- Given any macro, when it moves by one step, then the resolved plan changes (a unit test walks every macro across its range).
- Given a macro at 50, when the plan is resolved, then it equals the preset baseline, except Thicken, which is an absolute amount.
- Given De-ess or Space at 0, when the plan is resolved, then that stage or those sends are off.
- Given Clean above 50, when the plan is resolved, then the denoise amount moves from the preset's amount toward 0.9 (reached at 100); at or below 50 it scales as amount × m/50.

### FR-MIX-09 Auto engineer
Settings come from analysis measurements, every automatic change is recorded with its measurement and reason, and the artist can override everything. (PRD §4.5C, §9)
- Given a take whose analysis is ready, when auto runs (on track add or "Re-run auto"), then the track gets the settings from the rules in §6.4 and a list of actions, each with `code`, the measured value and unit, and the setting chosen.
- Given an advanced override, a macro and an auto value for the same parameter, when the plan is resolved, then the override wins over the macro, the macro over auto, and auto over the preset.
- Given a take whose analysis isn't ready, when auto runs, then the answer is 409 `analysis_not_ready`, and the track keeps its preset defaults, marked "waiting for analysis".
- Given a newer analyser version, when it lands, then no track changes until the artist presses "Re-run auto". A mix never changes sound on its own.
- Given any track change (preset, macros, overrides, bypass, role or new analysis), when the server re-resolves the track, then it sends them with the stored analysis to the audio service's `POST /v1/dsp/plan` and stores the plan, hash and actions it returns. Presets, macros, auto rules and hashing have one implementation, in the audio service; the server never re-implements them.

### FR-MIX-10 Placement on the timeline
Each take sits on the beat's timeline at its recorded offset, with nudge and trim. (PRD §4.4, §4.6)
- Given a take with `offset_ms` 1234 and a track `nudge_ms` of 10, when the mix renders, then a click at take time 0 lands at 1244 ms ±1 sample.
- Given a trim (`clip.start_ms`, `clip.end_ms`), when the mix renders, then only that part plays, with 5 ms raised-cosine fades at both edges.
- Given a 44.1 kHz beat and 48 kHz takes, when the mix renders, then both land at the right time and pitch (everything is conformed to 48 kHz).

### FR-MIX-11 Levels, pan, mute, solo and automatic gain staging
Every track has gain, pan, mute and solo, and auto-levelling sets the vocal-to-beat balance by loudness. (PRD §9)
- Given auto-level on, when the full mix renders, then the beat sits at −20 LUFS integrated, and each main track's loudness during its active 400 ms blocks is the style's vocal-over-beat offset (§6.6) above the beat in the same blocks, ±0.5 LU.
- Given doubles and ad-libs on auto, when the mix renders, then each sits at its role's offset below the main (doubles −6 LU, ad-libs −4 LU) before the artist's trim.
- Given a trim, when the mix renders, then the effective gain is the auto gain plus the trim. With auto-level off, it's the gain alone.
- Given mute, when any render runs, then the track is silent, including its sends. Given solo in a render request, then only soloed tracks (and the beat, if soloed) play. Masters ignore solo.

### FR-MIX-12 Make room for the vocal (ducking)
The beat can dip under the main vocal, either in the vocal's presence band or in full. (PRD §9)
- Given ducking in `presence` mode at depth 3 dB, when the main vocal is active, then the beat's 1–5 kHz band drops by 3 ±1 dB, and it recovers within 300 ms after the vocal stops. Energy under 200 Hz is unchanged.
- Given ducking off, when the mix renders, then the beat equals its gain-applied input.

### FR-MIX-13 Buses and sends
Vocals share a glue bus and send to a shared reverb and a tempo-synced delay, with optional ducked echoes. (PRD §9)
- Given a beat with a confirmed BPM of 90 and a 1/8-dotted delay, when the mix renders, then the delay time is 500 ms ±1 sample.
- Given a beat with no BPM, when the mix renders, then the delay uses its millisecond time (default 250 ms), and the UI shows "No BPM: delay in ms".
- Given ducked echoes at 60%, when the dry vocal is active, then the delay return is lowered, and it comes back in the gaps.

### FR-MIX-14 Mastering
The master applies tone, glue, width and limiting, and hits a loudness target under a true-peak ceiling. (PRD §9)
- Given the Streaming target (−14 LUFS, −1.0 dBTP), when the master renders, then its integrated loudness is −14 ±0.5 LUFS and its true peak is ≤ −1.0 dBTP.
- Given the Loud (−11) or Club (−9) target, when it renders, then the ceiling is −2.0 dBTP (Spotify's guidance for masters louder than −14 LUFS), and the same ±0.5 LU tolerance applies.
- Given a target that needs more than the peak-reduction bound (§6.7), when the master renders, then it stops at the bound, reports `target_reached: false` with the loudness achieved, and the feedback explains why.
- Given output rate 44.1 kHz (the default) or 48 kHz, when the master renders, then the mix is resampled before the master chain, so the ceiling holds at the delivered rate.

### FR-MIX-15 Export and download
The artist downloads the master as WAV 24-bit or MP3 320 kbps, and any vocal stem as FLAC 24-bit. (PRD §5B)
- Given a ready master, when the artist downloads it, then the file is named `<song title> (Master).wav` or `.mp3`, is served as an attachment through core's `files.send_file` with `attachment_name`, and supports Range.
- Given an export, then its tags carry the song title and the artist name from `profile.get_profile` (left out when the artist has none): WAV in a `LIST INFO` chunk (`INAM`, `IART`), MP3 in ID3v2.4 (`TIT2`, `TPE1`).
- Given an MP3 export, when it is encoded, then its decoded true peak is ≤ −0.1 dBTP. If it isn't, the encode is redone with a trim equal to the overshoot plus 0.1 dB.
- Given a track, when the artist downloads its stem, then the file is the dry processed vocal at 48 kHz, starting at take time 0.

### FR-MIX-16 Loudness-matched before and after
Every comparison plays the "before" and "after" at equal integrated loudness, so "louder" never fakes "better". (PRD §4.5C)
- Given a ready A/B pair, when the compare player toggles, then the louder side is attenuated by the LUFS difference, and the readout says "Level matched: −3.2 dB on After".
- Given a silent side (LUFS null), when comparing, then level matching is off for that pair and labelled "Silent: not level matched".
- Given the vocal compare, then "before" is the raw take and "after" is the processed track, both solo. Given the mix compare, "before" is bypass (same levels and pans, all engineering off) and "after" is processed. Given the master compare, "before" is the full mix and "after" is the master.

### FR-MIX-17 Range previews that match the final
A preview of a 5–60 s range renders in seconds and is the same audio as that part of the full render. (PRD §9)
- Given any preset and role, when a range render is compared with the same range cut from the full render, then the peak residual is ≤ −60 dB relative to the range's peak.
- Given a range shorter than 5 s, longer than 60 s, or outside the song, when it's requested, then the answer is 400 `invalid_range`.
- Given a mix preview whose plan carries the `staging` a mix returned, when the staging's `basis` matches the preview's own (the same stems, offsets, nudges, clips, level offsets, trims, auto-level switches, pans, mutes, solo set, beat file, beat trim and beat auto-level), then it reads only its window from each stem and doesn't recompute whole-song gains: a 20 s preview of a 3.5-minute 6-track mix renders in under 2 s, and it still nulls against the full render. Bus, send and ducking settings and the variant may differ.
- Given a mix preview whose staging `basis` doesn't match, when it's requested, then the audio service refuses it with 422 `staging_stale` before rendering, and the server renders the preview without staging. Given a full mix with staging, then the answer is 400 `invalid_request`: a full mix always measures its own.
- Masters render full-length only, because the loudness target is a property of the whole song.

### FR-MIX-18 Render cache and plan snapshot
Identical requests reuse one render. A render always renders the plan it was hashed from. (PRD §9)
- Given a ready render with the same settings hash and the current DSP version, when the same render is requested, then the answer is 200 with that render and no job is queued.
- Given a queued or running render with the same hash, when it's requested again, then the answer is 202 with the same render and job.
- Given the mix changes after a render was queued, when the job runs, then it renders the stored plan, not the new mix state.
- Given any change to any input, parameter, range, variant, solo set or format, when the hash is computed, then it differs.
- Given a render request to the audio service, when its `plan_hash` isn't the hash of its `plan`, then the audio service refuses it with 422 `plan_hash_mismatch` before doing any work, even when every render slot is busy.

### FR-MIX-19 Render status, progress, supersede and failure
Renders report status, a progress percentage and a named stage. A newer preview replaces a queued older one, and failures are clear and retryable. (PRD §9)
- Given a running full-mix render, when it's polled, then it shows `running` with `progress` 0–100 and `stage` (`stems`, with "2 of 5"; then `mix`, `master` or `encode`).
- Given a queued preview, when a newer preview for the same song arrives, then the older one becomes `superseded` and its job exits without work.
- Given an unreachable audio service, when the job runs, then it retries twice with backoff, then fails with `render_failed` and a plain `detail`. Requesting it again re-queues the same render.

### FR-MIX-20 Non-destructive, with restorable history
Originals never change, and any master can restore the mix settings it was made with. (PRD §5C)
- Given any render, when it completes, then the take, beat and analysis files are byte-identical to before.
- Given a master in the history, when the artist restores it, then the mix settings become that master's snapshot, the revision goes up by one, and nothing is deleted.

### FR-MIX-21 Engineer feedback
After a full mix or master, the artist gets plain-language notes: what was measured, what the chain did (measured, not claimed), and suggestions tied to real controls. (PRD §4.5C)
- Given a ready full mix or master, when feedback is generated, then it lists measured problems (§6.9), the actions with before and after numbers from the render's own measurements, and up to five suggestions, each naming a control path and value.
- Given a suggestion, when the artist presses Apply, then it goes through the normal track or mix PATCH. Suggestions naming an unknown control or an out-of-range value are dropped before they are stored.
- Given the AI is unavailable or over budget, when feedback is generated, then the measured problems and actions still show from templates, with `ai_notes: "unavailable"`.

### FR-MIX-22 Retention and storage
Short-lived renders are swept, deliverables are kept, and storage use stays bounded. (PRD §5B)
- Given previews, when they are unused for 24 hours, or a song has more than 40, then the oldest are deleted with their files.
- Given stems and full mixes, when they are unused for 14 days, then they are deleted (they can be rebuilt).
- Given masters, then the five newest per song and any marked "Keep" are never swept. Others are swept after 30 days.
- Given a render that would exceed the user's storage quota, when it's requested, then the user's least-recently-used previews, then stems and mixes, are evicted first. If it still doesn't fit, the answer is 413 `quota_exceeded` (core's code) and nothing is queued.

### FR-MIX-23 Deletion
Deleting a song, a take or an account removes the matching mix data and files. (PRD §5B)
- Given `delete_all_for_song`, when it runs, then the song's mix, renders and render files are gone, and a second call is a no-op.
- Given `delete_all_for_user`, when it runs, then every mix, render and render file of that user is gone.
- Given a deleted take, when recordings calls `remove_take_from_mix(user_id, take_id)`, then any track still naming it and its stem renders are removed (the mix revision goes up when a track goes). A render request or restore that still names it answers 409 `take_missing`, never a 5xx.

### FR-MIX-24 Service functions for other modules
Other modules reach mix only through these functions, each scoped by `user_id` first. (PRD §4.6, §5C)
- `list_renders_for_song(user_id, song_id, { before, limit })` follows songs' history-source contract: ready full mixes and masters (`in_history: true`) strictly older than `before` (`{ at, id } | null`), ordered by `(finished_at desc, id desc)`, each with kind, target, achieved loudness and `finished_at`.
- `list_recent_renders_for_user(user_id, { limit })` (limit up to 20) gives the dashboard the newest ready full mixes and masters across the artist's songs, with song id, kind and `finished_at`.
- `count_mixes_using_take(user_id, take_id)` counts mixes with a track on the take (recordings refuses a delete with 409 `take_in_mix` when it isn't 0); `count_mixes_using_beat(user_id, beat_id)` counts mixes with a kept full mix or master rendered on the beat (beats refuses a delete with 409 `beat_in_use`).
- After a full mix or master finishes, or is deleted or swept, mix sends `songs.set_song_milestones(user_id, song_id, { has_mix, has_master })` with whether the song still has a ready full mix and a ready master.
- Given two renders finishing in the same millisecond, when `list_renders_for_song` pages to the end, then each appears exactly once.

### FR-MIX-25 Vocal rider, multiband compression and stage order
A track can ride its vocal level, compress three bands on their own, and reorder its tone and dynamics stages. The rider and the multiband compressor are bypassed until the artist sets their bypass to `false`.
- Given a phrase 12 dB louder than the next one, when the rider runs (range 6 dB, speed 300 ms), then the gap between them shrinks to 4 dB or less, and the quiet phrase comes up by the full range.
- Given noise between two phrases at the take's active level, when the rider runs, then the noise level changes by at most 0.5 dB; after a loud phrase it is never raised; digital silence stays silent.
- Given a loud 120 Hz tone and a quiet 1 kHz tone, when the multiband compressor runs (thresholds −24 dB, ratio 4), then the low band drops by 6 dB or more and the mid band moves by at most 0.2 dB.
- Given any signal, when it is split at the crossovers, then the three bands add back to it within 1e-12, and a tone at a crossover frequency is −6 dB in each neighbouring band (Linkwitz-Riley 4th order).
- Given a `stage_order` that isn't each of `eq_corrective, compressor, parallel, multiband, eq_tone, de_ess, color, saturation` exactly once, when a track is patched, then the answer is 400 `validation_failed`. `null` goes back to the default order.
- Given a different `stage_order`, when the stem renders, then the output and the plan hash change.
- Given the default order with the rider and multiband bypassed, when a stem or a mix renders, then the samples are bit-identical to the chain before these stages existed (pinned sha256 in `audio/tests/dsp/test_determinism.py`), and a plan stored before them keeps its hash.

### FR-MIX-26 Slapback and reverb ducking
- Given the delay note `slap` with `slap_ms` 120, when the mix renders, then the delay return holds one echo 120 ms after the vocal (±3 ms), its next repeat is at least 13 dB lower (feedback is held at 0.2 or less), and the BPM is ignored.
- Given reverb `duck_db` 9, when the vocal is active, then the reverb return is at least 4 dB lower than with `duck_db` 0, and within 1 dB of it in the gaps after the vocal.
- Given `duck_db` 0 (the default), when the mix renders, then the reverb return is added exactly as before.

### FR-MIX-27 Saved presets
An artist saves a track's preset, macros, overrides and stage order under a name and applies it to any track later.
- Given a name of 1–40 characters (trimmed), when the artist saves a preset, then it is stored as their own and listed newest first; a missing stage order saves the default.
- Given 50 saved presets, when the artist saves another, then the answer is 409 `user_preset_limit`.
- Given a saved preset, when it is applied to a track with the mix revision in `If-Match`, then the track's preset, macros, overrides and stage order become the preset's, the plan is resolved again and the revision goes up by one; bypass, levels and sends stay. A stale revision is 409 `revision_conflict`, a missing `If-Match` 428.
- Given another artist's preset, when it is applied or deleted, then the answer is 404. Anonymous callers get 401.
- Given an account deletion, when it runs, then the artist's saved presets are deleted with the rest of their data.

## 3. Screens and interactions

The mixer lives at `/songs/:song_id/mix` in `client/src/features/mix/`. Previews, full mixes, masters and every export come from a server render. The browser plays those files, applies the A/B level-match gain and meters playback; its one processing path is live mode (below), an instant mix that approximates the render and never produces a file.

**Layout.** The page sits in the studio shell (`docs/design/app-ui.md` → Studio v2 → Mix page) under the heading "Awaaz ko beat mein bithao.". The console docks above the timeline: one channel strip per beat, vocal track and open stem with a live meter, a fader with the auto value shown ("Auto −7.3 dB · Trim +1.0 dB"), pan, mute and solo (the studio's shared lane state) and an effect chip into the rack, then the master section with the output meter, the last mix's loudness and Render mix. The console's top edge, the side panel's left edge and the timeline's top edge drag to resize (mouse, touch, or arrow keys, Home and End on the separator; a double-click resets), each remembered in this browser. On the page: the Player, then two tabs: Enhance (one track at a time) and Mix (the whole song, with the master cards), then Final render (preview, Master, the rendered before and after, a progress bar with the named stage). The Player has a lane per vocal track with its waveform (from peaks files, never decoded in the browser), a playhead, and a drag-to-select loop range. The selected track's panel has a role badge, the preset picker, eight macro knobs (the quick path), "Leave out of the render" (the track's `mute`) and "Re-run auto". Under the strips is the effects rack, the main view: in the Enhance tab, the selected track's vocal chain; in the Mix tab, the whole-song effects. An engineer feedback panel opens as a side drawer.

**States.**
- Loading: skeleton lanes.
- No mix yet: "Mix this song" creates it; the studio's Next button on Mix does the same ("Create the mix"), and only one create runs at a time. While a take is still being processed or analysed the page says so and Next waits for it, but "Mix this song" stays available. If the song has no beat and no takes, the page links to Record instead.
- Analysis pending for a track: badge "Waiting for analysis: preset defaults in use". Re-run auto unlocks when analysis is ready.
- Rendering: a progress bar with the stage text ("Cleaning vocals 2 of 5", "Mixing", "Mastering", "Encoding MP3"). Playback continues on the last ready render, with a "You're hearing the previous render" badge. When the new one is ready, it swaps in at the current playhead.
- Failed: the problem `detail` and Retry.
- Missing take: the track shows "Take deleted" with Remove, and the take picker when another take of its role is ready.
- A starred take that isn't in the mix: a line under the heading says which take the mix uses instead, with "Use {take}". It swaps the one strip of that role, or adds a strip when the role has none or several.
- No vocal in the mix: "Add a take" says so and lists the ready takes.
- Ready: normal.

**Takes.** Each strip has a take picker (the other ready takes of its role), and "Add a take" beside the strips lists every ready take the mix doesn't use. Swapping PATCHes the track's `take_id`: preset, macros, overrides, level, pan and sends stay, the auto settings are worked out from the new take's analysis, and nudge and clip start over because they were set for the old take.

**Editing.** Knob, fader and pan changes PATCH the mix (debounced 300 ms, with `If-Match`). On 409 `revision_conflict`, the client refetches and reapplies the field the artist just changed. With "Preview after every change" on (off by default, since changes are heard live), the client requests a preview after a save: the loop range if one is set, otherwise 20 s around the playhead, of the soloed lanes or the whole mix. "Render mix" (the console's master section, and the studio's Next button on Mix) renders the full song before (bypass) and after (processed) and loads them into the compare; "Master" requests the master.

**Player and live mode.** The page has one player, the studio transport: its play button, the page's own large play button and Space all play the live mix, with nothing rendered first. A clear "Original / Mixed" switch sits in the page's Player and in the console's header (C on the keyboard), with the side being heard named beside it ("Playing: Mixed"). Mixed is the live mix; Original is the mix's raw takes and the beat, placed the same, with no effects and no faders (mute and solo still count). Both run from the same sources at the same sample, the original delayed by the live chain's latency, so a switch is a short crossfade at the same position. "Match loudness" (on by default) moves only the original to the mix's running loudness, never past the level where its peaks would clip, and says so when it stops short; the mix's own level never moves, so a fader is heard for what it does. An edit reaches the sound before the page renders or the save leaves: overrides and bypasses are laid over the resolved plan, and saves run one at a time in the background. A preset, a macro and the song style are resolved by the audio service, so their sound follows its reply (sent after 40 ms). Under the player, "Not heard live: …" names the effects that are on but only the final render applies, and a changed effect order. Until a first full render has measured a track's auto gain, the live mix uses a typical one (main 0 dB, double −6, ad-lib −4), and takes the measured one when that render is ready. If the live mix can't start, the transport plays the plain takes and the page says so, with Retry. How it works: an instant preview in the browser (`client/src/features/mix/live/`), so knob, fader, pan, mute, solo, send, bus and master changes are heard at once instead of after a render. The beat's and each take's sync copy are decoded once and run through Web Audio. Each track runs the §6.1 chain in order, every stage bypassable and updated in place with `setTargetAtTime`: hum notches; a 24 dB/oct high-pass; the gate (our AudioWorklet downward expander, attack 1 ms, release 120 ms); corrective bells; the peak and leveler compressors with makeup; parallel compression; tone EQ; the de-esser (our split-band AudioWorklet: the band's level relative to the whole signal turns down only that band, between Linkwitz–Riley crossovers); the color low-pass; saturation (the asymmetric tanh as a 4x-oversampled WaveShaper, dry/wet); the doubler (two LFO-modulated delays panned L/R, high-passed at 150 Hz); and the output limiter (our lookahead brickwall AudioWorklet). Denoise, plosive and breath need offline analysis, so live mode passes audio through them (`liveSupported` is false) and the UI labels them "applied in final render"; the bit crusher, mono bass and the master's loudness target are render-only as well. The input is normalised to −20 by an unweighted gated loudness, and a send that follows the preset uses a fixed live level. The mix adds the fader (auto gain + trim), constant-power pan, mute and solo, the vocal glue, a reverb from a generated impulse (type, size, damping) with pre-delay and tone, the tempo-synced delay with feedback, tone, width and ducked echoes, beat ducking keyed by the main vocal (our AudioWorklet, presence band or full), and the master's tilt, low and air shelves, mid/side width and a limiter at the ceiling. An AnalyserNode on the output feeds the spectrum view, which also takes the rendered player's analyser. The live sound is an approximation of the render (causal filters instead of zero-phase ones, the browser's compressors, free-running LFOs, no loudness-targeted master gain); exports and the A/B renders always come from the server.

**Effects rack.** Every stage of §6.1 after conform is its own card, in chain order and numbered: Input level, Hum removal, Noise reduction, High-pass filter, Plosive control, Breath reduction, Noise gate, Parametric EQ, Compressor, Parallel compression, Tone & Air, De-esser, Color (low-pass / lo-fi), Saturation, Doubler, Limiter. A card has a bold header with its family (Clean-up, EQ, Dynamics, Character or Space, each with its own accent colour, icon and name), a one-line "what it does", and an on/off switch; a bypassed card is dimmed and says "Bypassed". The Limiter can't be bypassed and shows "Always on" with a lock. Each parameter is a knob with its units and the bounds of `CHAIN_BOUNDS`; values set by auto show an "A" marker, values set by a macro an "M" marker, and overrides show "Override" with a reset (the reset button, a double-click or Backspace on the knob). A card with any override has a Reset that clears all of them. Switching a stage off sets its `bypass`; switching it on clears the bypass and sets the stage's own `enabled` override, so a stage the preset leaves off (gate, hum, breath, colour, doubler) can be turned on. The Parametric EQ edits up to three bells (frequency, cut, Q) as one list; "Back to auto bells" clears the override. The high-pass, Parametric EQ and Tone & Air cards draw their frequency response from the settings (RBJ biquads at 48 kHz, the 4th-order Butterworth high-pass), and the Compressor card draws the static transfer curve of its peak and leveler stages.

The Mix tab's cards are bound to the mix's own fields: Reverb (space, pre-delay, size, damping, tone), Delay (note or free time, feedback, tone, duck, wide), Beat ducking (on/off, vocal range or whole beat, depth), Stereo (each track's pan, master width, mono bass), Master tone (tilt, low end, air, glue) and Master limiter & loudness (target, custom loudness and ceiling, clipper, output rate, and the last master's readouts; always on). Every card edit goes through the same debounced, `If-Match` PATCH as the strips. The cards come from two registries in `client/src/features/mix/lib/` (`stage-registry.ts` for the chain, `mix-effect-registry.ts` for the mix), so a new stage is one entry.

**Compare bar** (Final render). The Before and After buttons, the level-match readout, the scope (Vocal, Mix or Master) and the loop toggle. Both sides play at once through two media elements into Web Audio gain nodes. A toggle crossfades the gains in 20 ms, and a drift check re-aligns the hidden element whenever the two differ by more than 15 ms. "Level match" is on by default, and turning it off shows "Unmatched: louder side may sound better".

**Release page.** `/songs/:song_id/release` (`routes/release-page.tsx`, the studio's Release step; layout in `docs/design/app-ui.md` → Studio v2 → Release page) is where the artist hears and ships the master. It lists the song's masters and recent mix renders and uses the same endpoints as the mixer: the target is a `PATCH` of `master.target`; "Master the song" (also the studio's Next button on Release) requests a WAV 24 master; a ready master plays on the compare player against the newest full processed mix (the master compare of FR-MIX-16); the loudness reads in words from `master_result` (on target within 0.5 LU, else how far and why, and the true peak against the ceiling); each export format downloads the newest ready master of that format whose settings still match, or renders one; "All masters" opens the master history below; "Mark as finished" sets the song's status (`PATCH /songs/{id}`, songs FR-SONG-03). The pure rules are in `lib/release.ts`.

**Export dialog.** Format (WAV 24-bit, MP3 320), the target and ceiling summary, output rate, a file name preview, and "Render and download". It warns when tracks are muted and when the target wasn't reached. The track menu offers "Download vocal stem (FLAC 24-bit)". Master history lists each master's date, target, loudness achieved, Keep, Download, "Restore these settings" and Delete; a master whose settings hash differs from the current mix's master plan is labelled "Settings changed since this master", and nothing re-renders on its own.

**Feedback panel.** Three groups: "What we measured", "What we did" (before → after numbers) and "Try this" (with Apply). Status reads generating, ready, or AI notes unavailable.

**Keyboard** (disabled while focus is in a text input). Space and L are the studio transport's (play or pause, loop); Enter renders a preview; C switches Original and Mixed; ↑ and ↓ select a track; M mutes and S solos the selected track's lane; Shift+↑ and Shift+↓ move its fader ±0.5 dB; Alt+← and Alt+→ nudge it ±5 ms; E opens Export; F opens feedback; ? shows the shortcuts; Esc closes a drawer or dialog. Knobs are `role="slider"`: arrows step by 1, PageUp and PageDown by 10, Home and End go to the limits, double-click or Backspace resets to the preset value, and Enter allows typing an exact value. Every control has a label, render progress is in an `aria-live` region, and dialogs trap focus and return it.

## 4. API

Under `/api/v1`. Shapes are in `shared/src/contracts/mix.ts`. Every mutating mix route needs `If-Match: "<revision>"`. All routes need a session (401 without one), and state-changing routes need an allowed `Origin` (core).

| Method | Path | Purpose | Who | Success | Errors (`code`) |
|---|---|---|---|---|---|
| GET | `/mix/presets` | Presets, macros, targets, bounds | signed in | 200 | 401 |
| POST | `/songs/{song_id}/mix` | Create the mix (optional `take_ids`) | owner | 201 + Location | 400, 404, 409 `mix_exists`, 409 `nothing_to_mix`, 409 `take_not_in_song` |
| GET | `/songs/{song_id}/mix` | Mix with resolved plans, auto actions, auto gains, feedback | owner | 200 | 404 |
| PATCH | `/songs/{song_id}/mix` | Style, beat, buses, master (merge patch) | owner | 200 | 400, 404, 409 `revision_conflict`, 428 `revision_required` |
| POST | `/songs/{song_id}/mix/tracks` | Add a take as a track | owner | 201 + Location | 400, 404, 409 `track_exists`, `take_not_in_song`, `track_limit`, `revision_conflict`, 428 |
| PATCH | `/songs/{song_id}/mix/tracks/{track_id}` | Swap the take (`take_id`, same role), or change gain, pan, mute, nudge, clip, preset, macros, overrides, bypass, sends, auto_level | owner | 200 | 400, 404, 409 `track_exists`, `take_not_in_song`, `revision_conflict`, 428 |
| DELETE | `/songs/{song_id}/mix/tracks/{track_id}` | Remove a track (idempotent) | owner | 204 | 404 (song), 409 `revision_conflict`, 428 |
| POST | `/songs/{song_id}/mix/tracks/{track_id}/auto` | Re-run the auto engineer (clears macros and overrides) | owner | 200 | 404, 409 `analysis_not_ready`, `revision_conflict`, 428 |
| POST | `/songs/{song_id}/mix/tracks/{track_id}/apply-preset` | Apply a saved preset (`user_preset_id`): preset, macros, overrides and stage order | owner | 200 | 400, 404 (song, track or preset), 409 `revision_conflict`, 428 |
| GET | `/mix/user-presets` | The artist's saved presets, newest first | signed in | 200 | 401 |
| POST | `/mix/user-presets` | Save a preset: `name`, `preset`, `macros`, `overrides`, `stage_order` | signed in | 201 + Location | 400, 401, 409 `user_preset_limit` |
| DELETE | `/mix/user-presets/{user_preset_id}` | Delete a saved preset | owner | 204 | 401, 404 |
| POST | `/songs/{song_id}/mix/restore` | Restore settings from a master's snapshot | owner | 200 | 400, 404, 409 `revision_conflict`, `take_missing`, 428 |
| POST | `/songs/{song_id}/mix/renders` | Request a render: `kind` stem, mix or master; `track_id`; `range`; `variant`; `solo`; `format` | owner | 200 (cache hit) / 202 `{render, job}` + Location | 400 `invalid_range`, 404, 409 `nothing_to_mix`, `take_not_ready`, `take_missing`, `mix_too_long`, 413 `quota_exceeded`, 429 `rate_limited` |
| GET | `/songs/{song_id}/mix/renders` | Renders by `kind` (cursor, newest first) | owner | 200 | 400, 404 |
| POST | `/songs/{song_id}/mix/feedback` | Regenerate engineer feedback | owner | 202 `{job}` | 404, 409 `no_full_render`, 429 `rate_limited` |
| GET | `/renders/{render_id}` | Status, progress, stage, measurements, file ids, result | owner | 200 | 404 |
| PATCH | `/renders/{render_id}` | `keep` flag (masters) | owner | 200 | 400, 404 |
| DELETE | `/renders/{render_id}` | Delete a render and its files (idempotent) | owner | 204 | — |
| GET | `/renders/{render_id}/download` | Attachment download with Range (core `files.send_file`) | owner | 200 / 206 | 404, 409 `render_not_ready`, 416 `range_not_satisfiable` |

Playback and peaks files stream through core's `/files/{file_id}`. Someone else's song, mix, track, take or render answers 404.

**Audio service (internal, `/v1/dsp/*`)**, called by the mix module (plan and presets) and by mix job workers (renders) with the shared token:

| Method | Path | Does | Errors |
|---|---|---|---|
| GET | `/v1/dsp/version` | `dsp_version` (DSP code version plus pedalboard, noisereduce, pyloudnorm, numpy, scipy, soxr, soundfile and libsndfile versions) | 401 |
| GET | `/v1/dsp/presets` | The preset catalogue: styles, presets with names, descriptions and macro defaults per role, the default preset per style and role, macros, each style's default buses, the master targets and the default master section | 401 |
| POST | `/v1/dsp/plan` | Resolves a plan and hashes it. `kind: "track"`: style, role, preset (null follows the style), macros, overrides, bypass, analysis (null before it's ready) and the role slot → the chain plan, `plan_hash`, effective preset, sends, level offset, effective macros, auto actions and default pan. `kind: "mix"`: a mix plan → the same plan and its `plan_hash`. `kind: "master"`: the stored master settings → the resolved master plan (a named target sets loudness and ceiling) and its `plan_hash` | 400 `invalid_request` (unknown stage or parameter, out-of-range value, a custom target without levels), 401 |
| POST | `/v1/dsp/chain` | Render a stem (full or range, processed or bypass) from a take key and a resolved chain plan with its `plan_hash`; write audio and peaks; return measurements and the stage report | 400 `invalid_request`, `invalid_storage_key` (also any output key that isn't of kind `render`), 401 `unauthorized`, 404 `input_not_found`, 415 `unsupported_audio_format`, 422 `audio_unreadable`, `duration_out_of_range`, `invalid_range`, `plan_hash_mismatch`, 503 `busy`, 504 `deadline_exceeded` |
| POST | `/v1/dsp/mix` | Render a mix (full or range, variant, solo) from stem and beat keys; write the work file, listen copy and peaks; return measurements, gains, the `staging` a range can reuse and the stage report | same (400 `invalid_request` also for staging on a full plan), plus 422 `mix_too_long`, `staging_stale` (the plan's staging was measured for other inputs: render without it) |
| POST | `/v1/dsp/master` | Master a full mix work file; write WAV 24 and optionally MP3 320; return the loudness result | same, plus 422 `silent_input` |

Every render request carries the `plan` and the `plan_hash` that `/v1/dsp/plan` returned for it, and the response echoes `plan_hash`. The plan hash covers the plan alone: the server's render key combines it with the render kind, input file ids, range, variant and format (ids and integers only, so no float rounding happens in TypeScript).

## 5. Data

**`mixes`** (owner: mix). One per song.
- `owner_id` ObjectId, `song_id` ObjectId, `revision` int (incremented with `$inc` on every mutation).
- `style`: one of `clean`, `trap`, `drill`, `boom_bap`, `lofi`.
- `beat`: `{ gain_trim_db` −24..12, `auto_level` bool, `mute` bool, `duck: { mode` off, presence or full, `depth_db` 0..9 `} }`. The beat file always comes from the song's current `beat_id`.
- `tracks[]` (≤ 24): `{ id, take_id, preset` (null = follow the style), `macros` (8 ints 0..100), `overrides` (stage → param → value, bounded per §6.1), `bypass` (stage → bool; `rider` and `multiband` count as `true` until set), `stage_order` (the reorderable stages in order, or null for the default), `gain_trim_db` −60..12, `auto_level` bool, `pan` −100..100, `mute` bool, `nudge_ms` −1000..1000, `clip: { start_ms, end_ms } | null`, `sends: { reverb_db, delay_db }` (−60..0 or null), `auto: { analysis_id, analyzer_version, actions[≤ 20], status` ready or waiting `}`, `auto_gain_db` (last computed, with `auto_gain_stem_hash`) `}`.
- `buses`: `{ vocal_glue` 0..100, `reverb: { type` tight, room or hall, `predelay_ms` 0..80, `size` 0..1, `damping` 0..1, `tone_hz` 3000..12000, `duck_db` 0..12 (0 = off) `}`, `delay: { note` 1/4, 1/8, 1/8d, 1/4t, 1/16 or slap, or `ms` 20..1000; `slap_ms` 60..160 (default 100); `feedback` 0..0.5; `tone_hz`; `wide` bool; `duck` 0..100 `} }`. A mix saved before `duck_db` and `slap_ms` reads them as 0 and 100.
- `master`: `{ target` streaming, loud, club, apple or custom; `lufs` −20..−7; `ceiling_dbtp` −3..−0.5; `tilt_db` −3..3; `low_db` −3..3; `air_db` −3..3; `glue` 0..100; `width` −100..50; `mono_bass_hz` off, 80, 120 or 160; `clipper` auto, on or off; `output_rate` 44100 or 48000 `}`.
- `feedback`: `{ status` none, generating, ready or failed; `render_id`; `ai_notes` ok or unavailable; `items[≤ 30]`; `generated_at }`.
- Timestamps `created_at` and `updated_at`.
- Indexes: `{ owner_id: 1, song_id: 1 }`, unique: every mix read and write; `{ owner_id: 1, "tracks.take_id": 1 }`: `count_mixes_using_take` and `remove_take_from_mix`.

**`mix_user_presets`** (owner: mix). An artist's saved presets, at most 50 each.
- `owner_id` ObjectId, `name` (1–40 characters), `preset` (a preset id or null), `macros` (macro → 0..100), `overrides` (as a track's), `stage_order` (the reorderable stages in order), `created_at`.
- Index: `{ owner_id: 1, created_at: -1, _id: -1 }`: the list, newest first, and the count for the cap.

**`renders`** (owner: mix).
- `owner_id`, `song_id`, `mix_id`, `kind` (stem, mix or master), `track_id` (stem), `variant` (processed or bypass), `range: { start_ms, end_ms } | null`, `solo[]`, `format` (flac24, wav_f32 with a flac24 listen copy, wav24 or mp3_320).
- `settings_hash` (the render key: the `plan_hash` values `/v1/dsp/plan` returned, combined with the render kind, input file ids, range, variant and format), `dsp_version`, `plan` (the resolved plan with its `plan_hash`, ≤ 64 KB), `mix_snapshot` (the mix settings at request time; masters only).
- `status` (queued, running, ready, failed or superseded), `progress` 0..100, `stage`, `job_id`, `attempts`, `error: { code, detail } | null`.
- `files: { audio, listen | null, peaks }` file ids. `audio` is the render's own file (a stem's FLAC, a mix's float WAV or a preview's FLAC, a master's WAV or MP3); `listen` is the playable copy of a float mix. `sample_rate`, `channels`, `duration_ms`.
- `measurements: { integrated_lufs | null, short_term_max_lufs, lra_lu, true_peak_dbtp, sample_peak_dbfs, plr_db, correlation, silent }` for the output; `input_measurements` (stems: the raw take's same fields plus `noise_floor_dbfs` and `sibilance_ratio_db`, measured before and after); `stage_report` (per stage: average and maximum gain reduction, noise floor before and after, auto gains, duck reduction); `master_result: { target_lufs, achieved_lufs, target_reached, gain_db, limiter_peak_reduction_db, clipper_db, passes }`.
- `beat_id` (the beat the plan used, or null), `in_history` bool (true once a full mix, `range: null`, or a master is ready; the history and dashboard sources), `finished_at` Date or null.
- `keep` bool, `last_used_at` (updated when served or reused), `expires_at | null`, timestamps.

Indexes:
- `{ owner_id: 1, settings_hash: 1 }`, unique: cache lookup and dedupe.
- `{ owner_id: 1, song_id: 1, kind: 1, created_at: -1, _id: -1 }`: the renders list by kind.
- `{ owner_id: 1, song_id: 1, finished_at: -1, _id: -1 }`, partial on `in_history: true`: `list_renders_for_song`.
- `{ owner_id: 1, finished_at: -1, _id: -1 }`, partial on `in_history: true`: `list_recent_renders_for_user`.
- `{ owner_id: 1, beat_id: 1 }`, partial on `in_history: true`: `count_mixes_using_beat`.
- `{ expires_at: 1 }`, partial where `expires_at` exists: the sweep.
- `{ owner_id: 1, last_used_at: 1 }`: quota eviction.

**Files and sizes** (3-minute song at 48 kHz):

| Render | Files kept | Size |
|---|---|---|
| Stem | FLAC 24-bit (mono; stereo with the doubler) | ~14 MB mono, ~28 MB stereo |
| Range preview | FLAC 24-bit listen copy | ~2.5 MB per 15 s |
| Full mix | 32-bit float WAV work file, plus a FLAC 24-bit listen copy | ~69 MB plus ~30 MB |
| Master | WAV 24-bit at the output rate (~48 MB at 44.1 kHz), plus MP3 320 on export | ~48 MB plus ~7 MB |
| Any render | Peaks file | ≤ 150 KB |

A finished song with six vocal tracks uses about 250 MB, plus up to about 100 MB of previews. Mix work files are float because integer formats silently clip samples above full scale. A listen copy carries a recorded `playback_gain_db` that keeps its peak ≤ −1 dBFS.

**Retention**: §FR-MIX-22. Deletion: §FR-MIX-23. Storage writes and quota go through core `files`; every render file (audio, listen copy, peaks) is a core file of kind `render`, its role being its slot in `files`.

## 6. Jobs and integrations

### 6.1 The vocal chain (stage order)
The chain runs in float64 for our own stages, one stage at a time, so only a stage's input and output are in memory. pedalboard stages run in float32 (pedalboard converts its input). The doubler, which feeds only the float32 safety limiter, stores float32, and the stem comes out of the limiter as float32. All stages are 48 kHz, mono until the doubler.

| # | Stage | How | Key parameters (bounds) |
|---|---|---|---|
| 0 | conform | Read the take's working PCM file, downmix to mono, resample the whole take to 48 kHz with soxr VHQ | none |
| 1 | input | Gain to −20 LUFS integrated, measured on the whole conformed take, so stems can render before analysis is ready | `trim_db` ±12 |
| 2 | hum | `PeakFilter` notches at f, 2f, 3f and 4f, Q 30 | `depth_db` −40..0 |
| 3 | denoise | noisereduce, stationary, profile from quiet frames (§6.2) | `amount` 0..0.9 |
| 4 | high_pass | Our 4th-order Butterworth (24 dB/oct, `filters.highpass`); pedalboard's `HighpassFilter` is first order | `cutoff_hz` 40..600 |
| 5 | plosive | `dynamic_band`: the level under 160 Hz against 200 Hz–2 kHz (attack 0.5 and 5 ms, both release 20 ms), measured against the median of that ratio 40–140 ms before and after (the higher side; silent frames don't count, and a frame with no sounding side is left alone); fires 4 dB above it, ratio 20 | `depth_db` 0..12 |
| 6 | breath | Gain inside analysis breath regions, 15 ms fades | `depth_db` 0..15 |
| 7 | gate | `NoiseGate` as a downward expander, ratio 2, attack 1 ms, release 120 ms | `threshold_db`, `ratio` 1..4 |
| 8 | rider | Bypassed until switched on. Gain toward the whole take's active level + `target_offset_db` (`dsp/rider.py`): 512-sample frames, a power average over about `speed_ms` of active frames, the gain clamped to ±`range_db` and interpolated per sample. A frame more than 20 dB under the target is a gap: the level and the gain hold, so noise between phrases is never ridden up | `range_db` 0..12 (6), `speed_ms` 50..1000 (300), `target_offset_db` −12..12 (0) |
| 9 | eq_corrective | Up to 3 `PeakFilter` bells | `freq_hz` 100..8000, `gain_db` −12..0, `q` 0.5..8 |
| 10 | compressor | Peak `Compressor` (ratio 3–8, attack 0.5–5 ms, release 30–100 ms), then leveler `Compressor` (ratio 1.5–3, 10–30 ms, 100–300 ms), then makeup `Gain` | thresholds −40..0, `makeup_db` 0..18 |
| 11 | parallel | `Mix([Gain(0), Chain([Compressor(ratio 10, 1 ms, 100 ms), Gain(blend)])])` | `threshold_db`, `blend_db` −40..−3 |
| 12 | multiband | Bypassed until switched on. Three bands split by Linkwitz-Riley 4th-order crossovers (`filters.crossover_bands`: a 2nd-order Butterworth low-pass forward and backward, its complement the high-pass, so the bands sum to the input exactly), each compressed by `dynamic_band` on its own RMS (attack/release 20/200, 10/120 and 5/80 ms, 3 dB knee, up to 24 dB); with no reduction the input passes unchanged | `low_hz` 80..1000 (250), `high_hz` 1500..10000 (4000), `low_threshold_db`, `mid_threshold_db`, `high_threshold_db` −60..0 (−24), `ratio` 1..10 (3) |
| 13 | eq_tone | Warmth `PeakFilter` 120–300 Hz, presence `PeakFilter` 2–6 kHz, air `HighShelfFilter` 8–16 kHz | gains ±6 dB |
| 14 | de_ess | `dynamic_band`, split-band (§6.3) | `low_hz` 3500..8000, `high_hz` 6000..12000, `threshold_rel_db` −30..0, `ratio` 1..10, `depth_db` 0..14 |
| 15 | color | Two cascaded `LowpassFilter`s, plus optional `Bitcrush` | `low_pass_hz` 2000..20000 or off, `bit_depth` 6..16 or off |
| 16 | saturation | Asymmetric tanh, 4x oversampled with a polyphase FIR, unity small-signal gain; only what the shaper adds is band-limited, DC-blocked at 10 Hz and mixed in, so the dry top octave stays flat | `drive_db` 0..18, `bias` 0..0.3, `mix` 0..1 |
| 17 | double | Two modulated-delay voices (L 11 ms ±1.2 ms at 0.31 Hz, R 17 ms ±1.5 ms at 0.43 Hz), LFO phase from the absolute sample index, voices high-passed at 150 Hz; outputs stereo | `amount` 0..1 |
| 18 | output | `BrickwallLimiter` (lookahead 5 ms, release 50 ms), cannot be bypassed | `ceiling_db` −6..−0.5 |

**Stage order.** Stages 0–8 and 17–18 keep their place. Stages 9–16 (`eq_corrective, compressor, parallel, multiband, eq_tone, de_ess, color, saturation`) run in the track's `stage_order`, a permutation of exactly those eight; the table shows the default order. The plan carries the order, so it is part of the plan hash.

**Stages added later.** The rider, the multiband compressor and `stage_order` default to the old behaviour (bypassed, the default order), and the plan hash leaves out every field at its default. A plan stored before them still validates, keeps its hash and renders bit-identical. The same holds for the reverb's `duck_db` and the delay's `slap_ms` in mix plans.

Not used, with reasons:
- pedalboard `Limiter`: it applies automatic makeup gain and hard-clips at 0 dBFS, so it can't hold a ceiling.
- `Distortion`: no oversampling and no asymmetry.
- `Chorus`, `Phaser` and `PitchShift`: their phase restarts with every render, so a preview wouldn't match the final (measured −0.9 dB residual).

pedalboard is pinned to 0.9.26, the version these classes and parameters were verified against.

### 6.2 Noise reduction
The profile comes from the whole conformed take: 2048-sample frames whose RMS is within 6 dB of the 10th percentile and at least 20 dB under the active level, taken in time order up to 10 s. noisereduce 3.0.3 runs with `stationary=True`, `y_noise=profile`, `n_fft=2048` and `padding=0`.

Our wrapper processes fixed chunks of 2^19 samples on the take's absolute timeline, each with 2^15 samples of context on both sides, and keeps the middle. Range renders therefore compute the same chunks as the full render. noisereduce's own chunking counts from the start of each input, which breaks that match.

### 6.3 De-esser and the shared `dynamic_band` helper
pedalboard has no de-esser and no sidechain input. A wideband compressor keyed on "s" would dip the whole voice on every sibilant, so the chain uses split-band dynamic EQ instead.
- **Band**: a zero-phase 4th-order Butterworth band-pass (`filters.zero_phase`: `sosfilt` forward, then backward from the forward pass's ringing over 4096 samples of padding, in float64 blocks). Zero-phase filtering is possible because rendering is offline, so the band stays phase-aligned with the input.
- **Detector**: 64-sample RMS frames of the band and of the full signal. The relative level r = band dB − full dB, so the trigger doesn't depend on how loud the take is. Band envelope attack 1 ms, release 60 ms; full-band 5 ms and 120 ms.
- **Gain**: reduction = min(depth, max(0, r − threshold) × (1 − 1/ratio)), with a 3 dB soft knee and 2 ms lookahead, interpolated to the sample.
- **Output**: y = x + (g − 1) × band, so g = 1 returns the input exactly.

Auto settings: the band is [0.7, 1.6] × the sibilance peak, clamped to 3.5–12 kHz. On a synthetic sibilant vocal it measures −8.7 dB in 5–10 kHz and 0.0 dB in 300 Hz–3 kHz.

`dynamic_band` also drives plosive control (a low band), beat ducking (the beat's 1–5 kHz band, with the main-vocal bus as an external sidechain) and ducked echoes (wideband on the delay return, keyed by the vocal bus). One helper, one test suite.

### 6.4 Auto engineer
`audio/app/dsp/auto.py` is a pure function from (role, preset, analysis) to (settings, actions). It runs inside `POST /v1/dsp/plan`, which the server calls whenever a track's settings or analysis change and which answers in milliseconds, so knob values still show immediately. It is the only implementation; the server stores its result.

| Measurement | Setting | Action |
|---|---|---|
| `integrated_lufs` | Reports the gain the input stage will apply (−20 − LUFS, clamped ±30); the chain measures the same value itself | `input_gain` |
| `snr_db` | denoise: ≥ 50 off; 40–50 → 0.4; 30–40 → 0.6; 20–30 → 0.8; < 20 → 0.85, gate on, warn | `denoise`, `noisy_room` |
| `hum` | notches when level > −65 dBFS | `hum` |
| `f0_p10_hz` | high-pass = clamp(0.75 × f0_p10, 70, 140) + role delta | `high_pass` |
| `plosives.per_minute` | depth < 1 → 3 dB; 1–4 → 6 dB; > 4 → 10 dB | `plosive` |
| `breaths` | 6 dB when any breath is found | `breath` |
| `spectrum_third_octave_db` against the LTASS reference (Byrne et al. 1994 long-term average speech spectrum, normalised at 1 kHz, 3-band smoothing) | Worst excess > 2 dB in 160–500 Hz (mud), 500–1250 Hz (box) or 2–6 kHz (harsh) → bell of −min(0.7 × excess, 6) dB, Q 1.4 (harsh Q 2). A deficit in 2.5–6 kHz raises the presence baseline (≤ +3); in 8–16 kHz, the air baseline (≤ +4) | `eq_mud`, `eq_box`, `eq_harsh`, `presence`, `air` |
| `sibilance.ratio_p95_db`, `peak_hz` | threshold = ratio − 4 dB; ratio > −6 dB → depth 10; band from the peak | `de_ess` |
| `crest_factor_db` | peak threshold = −20 + (crest − 8), clamped −30..−6; crest > 20 → leveler ratio 3 | `dynamics` |
| `clipped_sample_ratio` > 0.0005 | warning only (no repair) | `input_clipped` |
| `active_level_dbfs` < −40 | warning only | `recorded_too_quiet` |

### 6.5 Presets and macros
Presets are data in `audio/app/dsp/presets.py`. The server serves them as `GET /mix/presets` from the audio service's `GET /v1/dsp/presets`, and resolves every plan (preset < auto < macro < override, then bypass) through `POST /v1/dsp/plan`. Neither the server nor the client computes DSP parameters. The parameter bounds in `GET /mix/presets` (`chain_bounds`, `mix_bounds`) aren't in `/v1/dsp/presets`: the server takes them from `CHAIN_BOUNDS` and `MIX_BOUNDS` in `shared/src/contracts/mix.ts`, which must equal the field bounds of the audio service's models (`audio/app/dsp/models.py`). The audio service enforces its own bounds and answers anything outside them with 400 `invalid_request`. Main-role baselines:

| Preset | HPF | Peak / leveler | Parallel | Warmth / Presence / Air | Saturation | Color | Reverb, delay | Vocal over beat |
|---|---|---|---|---|---|---|---|---|
| Clean | 80 Hz | 4:1 / 2:1 | −24 dB | +0.5 / +2 at 4 kHz / +2 | 3 dB, 20% | — | room −22 dB, 1/4 −32 dB | +2.0 LU |
| Trap | 90 | 5:1 / 2.5:1 | −18 | 0 / +3 at 4.5 kHz / +4 | 6 dB, 30% | — | tight −24, 1/8d −24, ducked 60% | +1.0 |
| Drill | 100 | 6:1 / 3:1 | −15 | −0.5 / +3.5 at 3.2 kHz / +3 | 8 dB, 35% | — | tight −28, 1/8 −26, ducked 70% | +1.0 |
| Boom-bap | 75 | 4:1 / 2:1 | −20 | +1.5 / +1.5 at 3.5 kHz / +1 | 6 dB, bias 0.2, 40% | — | room −20, 1/4 −30 | +2.5 |
| Lo-fi | 120 | 4:1 / 2:1 | −22 | +2 / +1 at 3 kHz / −2 | 9 dB, bias 0.25, 50% | LPF 7 kHz, 12-bit | hall −18, 1/4 −26 | −1.0 |
| Phone/Radio | 450 | 6:1 / 3:1 | −12 | 0 / +4 at 2 kHz / 0 | 12 dB, 60% | LPF 3.4 kHz | off, 1/8 −30 | role default |
| Ad-lib hype | 150 | 8:1 / 3:1 | −12 | 0 / +4 at 4 kHz / +3 | 9 dB, 45% | — | room −20, 1/8d −18, ducked 50% | main −4 LU |

Role variants:
- Doubles: high-pass +60 Hz, mud cut −2 dB deeper, de-ess threshold −3 dB, Thicken 60, sends +3 dB. Two doubles pan ±60; one double stays centred with Thicken.
- Ad-libs: high-pass +40 Hz, presence +1.5 dB, peak ratio ×1.5, sends +4 dB, pans alternating ±45 in add order.

Macros (0–100; 50 is the baseline):

| Macro | Moves |
|---|---|
| Clean | at or below 50: denoise amount × m/50; above 50: from the preset's amount toward 0.9, reached at 100; gate on at ≥ 75 |
| Presence | presence gain ±4 dB |
| Warmth | warmth gain ±3 dB; saturation drive ±6 dB |
| Air | air shelf ±4 dB |
| De-ess | threshold ∓6 dB; depth ±5 dB; 0 = bypass |
| Space | reverb and delay sends ±15 dB together; 0 = off |
| Punch | peak threshold ∓5 dB; parallel blend ±10 dB |
| Thicken | doubler amount m% (absolute) |

### 6.6 The mix
- **Placement**: each track starts at `(offset_ms + nudge_ms + clip.start_ms)` at 48 kHz, with 5 ms fades on its clip edges.
- **Per track**: stem × (auto gain + trim) → constant-power pan (−3 dB centre) → vocal bus. The reverb and delay sends are taken post-fader.
- **Auto gain**: from full stems and the full beat. The beat goes to −20 LUFS. A main track's target is the median, over its active 400 ms blocks (within 15 LU of its 95th-percentile block), of beat loudness minus stem loudness, plus the style offset. Doubles go to main −6 LU and ad-libs to main −4 LU. The beat's auto gain is clamped to ±40 dB like the tracks'. Each track's blocks are measured over the stem's own extent on the timeline's 100 ms grid (the rest of the timeline is silence for it).
- **Vocal bus**: a stereo-linked glue compressor (`dynamic_band` wideband, keyed on max(|L|, |R|), 2:1, 10 ms, 120 ms, 3 dB knee) with its threshold at the bus's active level + 4 dB, scaled by `vocal_glue`. pedalboard's `Compressor` detects each channel on its own, which pulls the image toward the quieter side.
- **Reverb return**: a `Delay` pre-delay (mix 1) → `Reverb` (wet 1, dry 0; tight 0.25/0.7, room 0.45/0.55, hall 0.75/0.45 for size and damping) → high-pass at 300 Hz → low-pass at `tone_hz` → ducked by the vocal bus by up to `duck_db` when it is above 0 (the delay's ducking settings: wideband, threshold 18 dB under the vocal bus's active level, ratio 100, 6 dB knee, 10/40 ms).
- **Delay return**: a `Delay` (time from the confirmed BPM, `feedback`, mix 1) → high-pass at 300 Hz → low-pass at `tone_hz` → optional +15 ms on R (`wide`) → ducked by the vocal bus. With the note `slap` the time is `slap_ms` (60–160 ms, the BPM ignored) and the feedback is held at 0.2 or less: one short slapback echo.
- **Beat**: gain, then optional ducking keyed by the main-role tracks.
- **Memory**: stems are read in chunks (48 kHz files by seeking) and summed into float32 buses that cover only the render window, one bus at a time: the main key, the beat, the vocal bus and glue, the reverb send, the delay send.
- **Staging**: every mix returns `staging` (beat gain, each track's auto gain and loudness over the beat at 0 dB, the vocal and main bus levels, and `basis`, the hash of every plan input those depend on: the beat key, trim and auto-level, the solo set, and each track's id, role, stem key, offset, nudge, clip, trim, auto-level, level offset, pan and mute). Staging is measured on the dry stems and beat up to where they end, before any effect tail, so bus and send settings never change it. A range plan may carry it back; the audio service recomputes the basis and refuses a mismatch with 422 `staging_stale`, else the range reads only its window. A full plan never carries it. Without it, a range computes the same values from the full-length inputs, for both variants.
- **Output**: the sum is written as float WAV (full renders) and as a FLAC listen copy, whose `playback_gain_db` is rounded down to 0.001 dB so its peak stays at or under −1 dBFS.
- **Bypass variant**: raw conformed takes, the same placement, auto gain computed on the raw takes, the same trims and pans. No chain, sends, bus or ducking.
- **Length**: max(beat end, last clip end + effect tail), with the tail ≤ 4 s. The mix is limited to 10 minutes.

### 6.7 Mastering
The full mix work file is resampled to the output rate, then:
1. Subsonic high-pass at 25 Hz: our 2nd-order Butterworth run forward and backward (zero phase, 24 dB/oct).
2. Mono bass: the M/S side channel high-passed at `mono_bass_hz` with the same zero-phase Butterworth.
3. Tilt: a `LowShelfFilter` and a `HighShelfFilter` at 1 kHz, ±tilt/2 each.
4. Low end: a `LowShelfFilter` at 100 Hz. Air: a `HighShelfFilter` at 12 kHz.
5. Glue: the stereo-linked compressor of §6.6 (2:1, 30 ms, 150 ms) with its threshold at the 90th percentile of 100 ms RMS minus `glue`/100 × 3 dB.
6. Width: the side gain above the mono-bass frequency.
7. Clipper (auto-on for Loud and Club): a hard clip at the true peak minus 2 dB, computed at 4x and added back as `x + downsample(clip(u) − u)` with `u` the upsampled mix, so only the clipped-off part passes the oversampling filters and the top octave stays flat (within 0.5 dB to 19 kHz where nothing clips).
8. Gain search and limiting (below).

**Gain search.** The input gain g goes into a `BrickwallLimiter` (ceiling, release 60 ms, lookahead 5 ms). g is searched with a bracketed Illinois (regula falsi) method in fast mode (`true_peak=False`) until it's within 0.1 LU, in at most 8 passes. The gain goes into the limiter as a pedalboard `Gain` ahead of it. Limiting starts at g_min = ceiling − pre-limiter true peak; the upper bound is g_max = g_min + 8 dB (10 dB when the clipper is on). When the target isn't bracketed (the bound, or the linear estimate target − unity, is still under it), a golden-section search over [g_min, g_max] finds the loudest gain, which on dense material sits below the linear estimate; a point over the target becomes the top of the bracket.

The bound is needed because loudness through a limiter is non-linear and drops again past about 9 dB of limiting, so an unbounded search diverges and overflows float32 to NaN.

**Final pass.** One pass with `true_peak=True`, then a true-peak measurement with our 4x meter. If it's over the ceiling, the internal ceiling is lowered by the overshoot plus 0.05 dB, at most twice. The limiter's true-peak mode can still overshoot slightly: −0.94 dBTP with the ceiling set to −1.0.

**Targets.**

| Target | Loudness | Ceiling |
|---|---|---|
| Streaming (default) | −14 LUFS | −1.0 dBTP |
| Apple | −16 | −1.0 |
| Loud | −11 | −2.0 |
| Club | −9 | −2.0 |
| Custom | −20..−7 | −3..−0.5 |

**Output.** WAV 24-bit through `pedalboard.io` at the output rate. MP3 through ffmpeg `libmp3lame` CBR 320 kbps, then decoded and measured (FR-MIX-15).

### 6.8 Jobs
Handlers live in `server/src/modules/mix/jobs.ts`; payloads hold ids only and the owner comes from the job. Every handler first reloads its render and exits if the render is `superseded` or already `ready`.

| Type | Input | Work | Audio calls (deadline) | Concurrency, timeout, attempts |
|---|---|---|---|---|
| `render_chain` | `render_id` | Render one stem | `/v1/dsp/chain` (180 s) | group `render` (`MIX_RENDER_CONCURRENCY`, default 2), 15 min, 3 attempts: 2 retries with core's backoff on connection errors, timeouts and 5xx; none on 4xx; 503 `busy` defers without an attempt |
| `render_mix` | `render_id` | Render missing stems (up to 3 at once, each its own cached stem render), then the mix; progress = finished stages / all stages | `/v1/dsp/chain`, `/v1/dsp/mix` (180 s) | same |
| `render_master` | `render_id` | Ensure the full mix exists, then master; MP3 when asked | `/v1/dsp/mix`, `/v1/dsp/master` (240 s) | same |
| `mix_feedback` | `song_id`, `render_id` | Build facts, call `ai.mix_advice`, validate suggestions, store | none | 2, 2 min, 2 attempts (1 retry); AI errors become `ai_notes: "unavailable"` |
| `render_sweep` | none (system job, `jobs.schedule` hourly) | Delete expired renders, then their files (§FR-MIX-22), then update milestones | none | 1, 10 min, 3 attempts; idempotent |

Audio deadlines travel as `X-Deadline-Ms`. When a full mix or master becomes ready, the handler sets `finished_at`, `in_history` and `beat_id` and calls `songs.set_song_milestones`.

`mix_feedback` is queued automatically after the first full mix of a revision and after every master, at most once per 2 minutes per song.

**Request flow.** POST `/renders` takes the stored plans (each track's chain plan and `plan_hash` from `/v1/dsp/plan`; the mix and master plans hashed by `/v1/dsp/plan` with `kind` mix or master), builds the render's `settings_hash` from the plan hash and the render's file ids, range, variant and format, and looks it up by `{ owner_id, settings_hash }`. The plan hash is the audio service's: sha256 of canonical JSON with sorted keys, numbers rounded half-up on their shortest decimal form (dB to 0.01, Hz and ms to 0.1, everything else to 4 decimals; ties away from zero) and integral values written as integers; `audio/tests/golden/dsp_settings_hash.json` pins the half-way cases.
- Ready with the current `dsp_version`: 200.
- Queued or running: 202, same render.
- Failed, or a stale version: re-queued in place.
- Missing: the render document and the job are inserted in one transaction (`jobs.enqueue` with the transaction's `session`).

The server reads `dsp_version` from `/v1/dsp/version` at start and every 5 minutes.

**Range renders.** The audio service extends the range with a pre-roll of max(3 s, the delay feedback's and the reverb's time to decay 80 dB), capped at 10 s (a 60 dB decay leaves the truncated tail right at the −60 dB null limit). It adds a 1 s post-roll, snaps the start to a multiple of 4096 samples, and trims back to the exact range. Every framed stage uses a power-of-two hop. Whole-song values (input gain, noise profile, auto gains, bus levels) always come from full-length inputs, or from stored `staging` whose `basis` matches the plan.

**Atomic writes.** Outputs are written to `<key>.tmp-<random>` and renamed into place. The server allocates every output key with `storage.new_key("render", ext)` and registers the files with `files.create_file_record` after success.

### 6.9 Engineer feedback
Facts sent to `ai.mix_advice(user_id, analysis, chain_settings)`:
- per track: the analysis measurements, the auto actions and the stem `stage_report` with before and after numbers (noise floor, sibilance ratio, average and maximum gain reduction, true peak);
- mix: the auto gains against targets, the duck reduction, bus gain reduction and correlation;
- master: `master_result`, LRA and PLR.

Problem codes: `noisy_room`, `input_clipped`, `recorded_too_quiet`, `harsh_sibilance`, `plosives`, `hum`, `muddy`, `harsh_upper_mids`, `vocal_buried`, `vocal_too_loud`, `mono_collapse` (doubler mono loss > 1.5 dB), `heavy_limiting` (> 6 dB), `target_unreachable`, `over_compressed` (PLR < 6 dB).

The ai module writes the text in the artist's language. Mix validates every suggestion against the contract's control paths and bounds.

## 7. Rules and edge cases

1. Originals (takes, beats, their working files and analyses) are never written; every render writes new files.
2. A render runs its stored `plan`. The current mix state never leaks into a queued job.
3. Silence: LUFS is `null` with `silent: true`. Level matching, auto gain and the master gain search skip silent inputs. A fully silent mix fails the master with `render_failed`, detail "The mix is silent". No NaN or infinity ever reaches JSON or audio.
4. A track whose take was deleted: renders answer 409 `take_missing` with the track ids. GET shows the track with `take_missing: true`.
5. A take that isn't ingested yet (no working file): 409 `take_not_ready`.
6. The song's beat changed: the mix uses the new beat and keeps the beat settings. Caches miss naturally, because the hash holds file ids.
7. No confirmed BPM: the delay uses its millisecond time, and the ruler shows seconds.
8. Clip trims are clamped to the take's duration. A trim under 100 ms is a 400.
9. Concurrent edits: every mutation checks `If-Match`. A stale revision is 409 `revision_conflict` with the current revision.
10. Two identical render requests at once: the unique hash index makes the second insert fail; it then loads and returns the first render.
11. A newer preview for the same song supersedes a queued (not running) preview.
12. Audio service down: retries, then `failed`, detail "The audio engine is unavailable. Try again in a minute." AI down: feedback shows facts only.
13. Storage: quota is checked before queuing; eviction runs as in FR-MIX-22. Files are deleted only after their render documents are deleted; the sweep removes orphans.
14. Mute applies to every render, including masters. Solo applies only to stem and mix renders.
15. Auto gain values shown in the UI come from the last full mix render. Before one exists, the fader shows "Auto (after first mix)".
16. A song longer than 10 minutes: 409 `mix_too_long` on render.
17. Delay feedback is capped at 0.5 and delay time at 1 s, so the range pre-roll covers the tail.

## 8. Security and limits

- Every query filters by `owner_id`. Songs are loaded through `songs.get_song_for_owner`, takes through `recordings.get_take_for_owner` (and listed through `recordings.list_takes_for_song`), beats through `beats.get_beat_for_owner`, analyses through `analysis.get_latest_analysis`, and the artist name through `profile.get_profile`. Every miss is 404.
- Clients never set `owner_id`, `status`, `settings_hash`, `plan`, `dsp_version`, file ids or measurements.
- Rate limits: 30 render requests per minute per user (cache hits included) and 6 feedback regenerations per hour per song, each 429 `rate_limited` with rate-limit headers. The three render types share core's `render` concurrency group, capped by `MIX_RENDER_CONCURRENCY` (default 2, defined in core §6.1), so at most two renders run at once in the process and more stay queued.
- Bounds: 24 tracks; ranges 5–60 s; 10-minute mixes; a 64 KB plan; 30 feedback items; 20 auto actions per track; every parameter as in §6.1.
- Audio service: shared-token auth on the internal network only. Storage keys match core's pattern `<kind>/<h2>/<h32>.<ext>` and resolve under the storage root (400 `invalid_storage_key` otherwise; the audio service platform in the analysis spec). A DSP worker process handles one render at a time with a memory budget of 1.5 GB per call, resident baseline included: stems and the beat are read in chunks, buses are float32 and cover only the render window, and no stage keeps a full-length copy it doesn't need (`tests/dsp/perf/test_memory.py` checks a 10-minute stem, 6-stem mix and master).
- Logs carry `render_id`, `kind`, `settings_hash`, timings and the error code, and never audio content or AI prompts and outputs. Client responses never carry storage keys or paths.

## 9. Verification

**Audio known-answer tests** (`cd audio && uv run pytest -q`, generated signals only):

| Test | Proves |
|---|---|
| `tests/dsp/test_chain.py` | input stage −30 → −20 ±0.1 LUFS; high-pass 100 Hz cuts 50 Hz by ≥ 18 dB and keeps 1 kHz within 0.1 dB; `PeakFilter` +6 dB at 1 kHz gives +6 ±0.2; compressor −10 dBFS through −20 at 4:1 gives −17.5 ±0.5; explicit makeup; 50 Hz hum notches ≥ 20 dB down; bypass equals removal; short buffers use an explicit (channels, samples) layout |
| `tests/dsp/test_denoise.py` | noise frames −10 dB or more, voice within 1.5 dB; fallback path below 0.5 s of quiet audio |
| `tests/dsp/test_dynamic_band.py` | de-ess band ≥ 6 dB down with 300 Hz–3 kHz within 0.5 dB; transparent below threshold; real pops after the 70 and 90 Hz high-pass ≥ 6 dB down at the stage and still lower at the output; deep close-mic vowels (1/k^1.5, 1/k^2, f0 85–110 Hz), deep syllables, shouts between silences and vibrato across 160 Hz within 0.5 dB under 160 Hz; ducking 3 ±1 dB with recovery under 300 ms |
| `tests/dsp/test_saturation.py` | mix 0 is the identity; unity small-signal gain; aliasing ≤ −70 dB; no DC |
| `tests/dsp/test_double.py` | correlation 0.3–0.95; mono sum within 1.5 dB |
| `tests/dsp/test_meters.py` | a faded fs/4 sine at 45° reads −3.01 dB sample peak and 0.0 ±0.1 dBTP; 997 Hz within 0.05 dB; silence gives LUFS null |
| `tests/dsp/test_mix.py` | offsets across 44.1 and 48 kHz land within ±1 sample; auto gain hits the style offset ±0.5 LU; float overs survive in the mix work file; the delay time from BPM is exact |
| `tests/dsp/test_master.py` | −14, −11 and −9 targets within ±0.5 LU and true peak ≤ ceiling; an unreachable target reports `target_reached: false` with finite numbers; the MP3's decoded true peak is ≤ −0.1 dBTP |
| `tests/dsp/test_range.py` | range against full render ≤ −60 dB for every preset and role, including the doubler and denoise |
| `tests/dsp/test_determinism.py` | rendering twice gives identical sha256 files for every format |
| `tests/dsp/test_api.py` | every `/v1/dsp/*` endpoint: missing or wrong token 401, bad body 400 `invalid_request` (including infinite, NaN and over-10-minute times), `input_not_found`, `invalid_storage_key` (traversal, and any output key that isn't of kind `render`), atomic output write, happy path; the version, chain, mix and master responses match `tests/golden/dsp_version.json`, `dsp_chain.json`, `dsp_mix.json` and `dsp_master.json` (numbers within 0.01, output sizes and digests aside since they follow the encoder builds), compared, never rewritten. These goldens change only through `uv run python -m tests.dsp.golden_responses` |
| `tests/dsp/test_plan.py` | `/v1/dsp/plan` answers every request in `tests/golden/dsp_plans.json` (every preset × role, auto on one analysis per role, a walk of every macro, every master target, a mix plan) with exactly the golden response; bad overrides, macros, slots and custom targets are 400; the settings-hash golden (a plan, its hash, the half-way rounding cases) is compared, never rewritten; renders refuse a plan whose hash doesn't match (422 `plan_hash_mismatch`); `/v1/dsp/presets` serves the catalogue. Goldens change only through `uv run python -m tests.dsp.golden_plans` |
| `tests/dsp/perf/test_render_times.py` (`-m perf`) | a 3-minute mono stem ≤ 10 s; a 15 s stem preview ≤ 2 s; a full mix with 6 cached stems ≤ 10 s; a mix with 6 stems from scratch ≤ 45 s on 4 vCPU; a master ≤ 20 s; a 20 s preview of a 3.5-minute 6-track mix with stored staging ≤ 2 s (the median of five calls in one fresh worker process); digital silence ≤ 1.5× the baseline time (no denormal slowdown) |
| `tests/dsp/perf/test_memory.py` (`-m perf`) | peak resident memory of one call, in a fresh process, for a 10-minute doubled stem, a 10-minute 6-stem mix and a 10-minute master: each ≤ 1.5 GB |

Reference timings on one core (3-minute 48 kHz mono stem, all stages): 7.6 s in total, with noise reduction 2.1 s, oversampled saturation 2.0 s and the rest under 1 s each. A 3-minute stereo master takes 5–12 s.

**Plan resolution and hashing** live in the audio service and are tested there: `tests/dsp/test_resolve.py` (every auto rule row at and either side of its thresholds; override beats macro beats auto beats preset; every macro step changes the plan) and `tests/dsp/test_plan.py` (above). **Unit tests** (Vitest): the server's render-key composition and its `/v1/dsp/plan` client against `audio/tests/golden/dsp_plans.json`; client `level-match.test.ts` (attenuate the louder side; null means unmatched).

**HTTP journeys** (`server/test/journeys/mix.test.ts`, with the fake audio service and fake AI at the process edge; each journey covers anonymous 401, owner, and another user 404):

| Id | Journey |
|---|---|
| J-MIX-01 | Create the mix: 201 and Location; GET shows tracks per role and queued stems; 409 `mix_exists`; 409 `nothing_to_mix`; 409 `take_not_in_song` |
| J-MIX-02 | Presets list: 200 with styles, track presets, macros and bounds |
| J-MIX-03 | Edit a track and the mix with If-Match: 200 and revision + 1; stale → 409; missing → 428; out-of-range macro → 400 with `errors`; unknown track 404 |
| J-MIX-04 | Add and remove tracks: 201; duplicate 409 `track_exists`; another user's take 404; 25th track 409 `track_limit`; DELETE 204 twice |
| J-MIX-05 | Re-run auto: actions recorded with measurements; analysis pending → 409 `analysis_not_ready` |
| J-MIX-06 | Stem preview: 202 → poll until ready → the same request is 200 (cache hit, same id); `invalid_range` 400; stem download |
| J-MIX-07 | A/B pair: processed and bypass mix previews of the same range; both ready with `integrated_lufs` |
| J-MIX-08 | Full mix with stage progress and reused stems → master WAV → MP3 export → download (attachment named `<title> (Master).wav`, title and artist tags, 206 on Range, 409 `render_not_ready` before ready); `has_mix` and `has_master` milestones set on the song |
| J-MIX-09 | Audio service down: retries, then `failed` with `render_failed`; POST again re-queues the same render |
| J-MIX-10 | The 31st render request in a minute → 429 `rate_limited` with headers |
| J-MIX-11 | Supersede: a second preview supersedes the queued first; a mix edit after queuing doesn't change the rendered plan |
| J-MIX-12 | History and deletion: list masters; Keep; restore a snapshot; DELETE a render 204 twice; `delete_all_for_song`; `delete_all_for_user` |
| J-MIX-13 | Take deleted: `remove_take_from_mix` drops the track and its stems; a stale restore → 409 `take_missing`; no 5xx |
| J-MIX-14 | Feedback: auto-queued after a full mix; fake AI items stored; invalid suggestions dropped; over budget → facts only |
| J-MIX-15 | Quota full: eviction runs, then 413 `quota_exceeded` with nothing queued |
| J-MIX-16 | Service functions: `list_renders_for_song` pages with `before` and `limit` without gaps or duplicates; `list_recent_renders_for_user`, `count_mixes_using_take` and `count_mixes_using_beat` count only the owner's mixes |
| J-MIX-17 | Rider, multiband, stage order, slapback and reverb ducking: defaults (bypassed, default order, `duck_db` 0, `slap_ms` 100), a PATCH saves and sends them to `/v1/dsp/plan` and the mix plan, out-of-bounds values and a bad order are 400, a mix saved before them shows the defaults |
| J-MIX-18 | Saved presets: save, list newest first, apply under `If-Match` (409 stale, 428 missing), delete; another artist's preset is 404; anonymous 401; bad bodies 400; the 51st is 409 `user_preset_limit`; account deletion removes them |

**Browser journeys** (`e2e/tests/e2e-mix-NN-<slug>.spec.ts`, real stack and audio service, seeded song, beat and two analysed takes):
- **E2E-MIX-01**: open the mixer; auto values shown; switch the style to Trap; preview renders; A/B toggles with the level-match readout; render the full mix; master with Streaming; export WAV and MP3; the downloaded files have the expected duration and format. The same flow is repeated keyboard-only (Space, Enter, C, E).
- **E2E-MIX-02**: FLAC, WAV 24-bit and MP3 renders play in Chromium, Firefox and WebKit.
- **E2E-MIX-03**: open the mixer; the rack shows the 18 chain cards in order; switch the De-esser off (the card dims); raise the Compressor threshold (it shows "Override"); reload, and both persist; Reset puts the threshold back.
- **E2E-MIX-04**: switch the Vocal rider on and move the Compressor before the Parametric EQ; reload, both persist and "Reset effect order" shows; save the track's sound as a preset, reset the order, apply the preset (the order comes back), delete it; the player names the rider as not heard live, and plays.
- **E2E-MIX-07**: with nothing rendered, Space plays the mix; the page's real audio output carries both the voice and the beat; muting Main removes the voice; dragging its fader while playing lowers it; Original and Mixed differ at the same position; the console, the side panel and the timeline resize, and the console keeps its height after a reload.

**Listening test** (a human, before release), on four real raw vocals (laptop mic in a reverberant room with a fan, cheap USB mic with sibilance, phone with plosives, a loud take that clips) over three beats (boom-bap at 90, trap at 140, drill at 142 BPM):
- [ ] Noise is clearly lower, with no warbling or "underwater" sound.
- [ ] Esses are softer with no lisp; pops are gone; breaths are quieter but natural.
- [ ] No audible pumping on the vocal or the master.
- [ ] Every word is intelligible over the beat on laptop speakers, earbuds and a phone speaker.
- [ ] In a level-matched blind A/B, at least 4 of 5 listeners prefer "after" on at least 3 of the 4 vocals.
- [ ] A −14 master sounds as loud as reference tracks in loudness-normalised playback; the −9 master doesn't distort.
- [ ] Doubles stay solid in mono.
- [ ] Preview and final sound identical.
- [ ] Each preset sounds like its name.

The objective checks on the same set: noise floor down ≥ 10 dB on the noisy vocals, sibilance ratio down ≥ 3 dB on the sibilant one, every master within ±0.5 LU and under its ceiling.

## 10. Open questions

1. **Listening-test material.** The listening test and the objective checks need four real raw vocals (with the singers' consent) and three beats you have the rights to. Can you provide them, kept outside git and pointed to by `LISTENING_SET_DIR`?

