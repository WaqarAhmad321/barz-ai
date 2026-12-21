# Requirements traceability

Every requirement in the [PRD](prd.md) (§4, §5, §6, §7, §8 and §10) and every requirement the owner gave beyond it, traced to the spec requirements (`FR-<CODE>-NN`) that implement it and the tests that prove it. Specs live in [../specs/](../specs/README.md); browser journeys in [../verification/journeys.md](../verification/journeys.md); AI eval cases (`E-NN`) in [../verification/ai-eval.md](../verification/ai-eval.md).

**Status.** *Covered*: an FR with acceptance criteria a test can check, and a journey, unit test area or eval case that proves it. *Partial*: some of the bullet has that, or it is only mentioned without checkable criteria; the note says what is missing and where it belongs. *Missing*: nothing implements it.

**Proof ids.** `J-<CODE>-NN` are a module's API or engine journeys, defined in its spec's Verification section (landing's `J-LAND-NN` are in `.claude/skills/landing/FLOWS.md`). `E2E-NN` are the cross-module browser journeys and `E2E-<CODE>-NN` a module's browser journeys, as indexed in [journeys.md](../verification/journeys.md). "Audio tests" are the known-answer pytest suites in the analysis and mix specs. "Fixture" means a labelled unit-test fixture with a threshold in the FR.

The analysis spec (`FR-ANA-NN`, `J-ANA-NN`) is written but not yet in the repo, pending an owner decision; rows that rely on it hold only once it lands.

## Summary

| | Covered | Partial | Missing |
|---|---|---|---|
| PRD §4 to §10 | 148 | 3 | 0 |
| Owner direction | 7 | 0 | 0 |
| Total | 155 | 3 | 0 |

## 4.1 A. Multilingual lyric writing

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.1A-1 | "Support Urdu, English, Roman Urdu and natural combinations" | FR-LYR-01, FR-LYR-03, FR-LYR-21, FR-SONG-17, FR-AI-16 | J-LYR-06, J-SONG-03 (Urdu-script round trip), E2E-06 step 5, E2E-SONG-05, lang-id fixture | covered | Urdu script gets lighter analysis by ADR 0005 |
| 4.1A-2 | "switch between languages within the same verse" | FR-LYR-03, FR-LYR-05, FR-LYR-07 | lang-id fixture (95 percent), J-LYR-03, E-02, E-03 | covered | |
| 4.1A-3 | "commonly used expressions, slang and conversational language" | FR-LYR-02, FR-LYR-04 (shorthand, R30), FR-LYR-05 (overrides), FR-AI-16 | unit shorthand map and overrides, E-29 | covered | |
| 4.1A-4 | "Support Punjabi expressions and vocabulary" | FR-LYR-03 (dialect `pa`), FR-LYR-16 (Punjabi query), FR-PROF-04, FR-AI-16 (CS-07) | unit Punjabi spellings, lang-id and rhyme-pair fixtures (each at least 15 percent Punjabi, 95 percent accuracy on the Punjabi share), `internal-rhymes.test.ts`, J-LYR-04 (`kudi`), E-05, E-12 | covered | |
| 4.1A-5 | "Preserve the intended meaning and language style" | FR-AI-09, FR-AI-16, FR-SONG-06 | judge M and E, E-01, E-03, J-SONG-04 | covered | |

## 4.1 B. AI lyric assistance

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.1B-1 | "Generate lyric suggestions based on an artist's concept or initial lines" | FR-AI-08, FR-AI-09 (`concept`, `continue`, `hook`) | J-AI-02, J-AI-12, E-08, E-16, E2E-01 step 7 | covered | |
| 4.1B-2 | "Suggest alternative versions of existing bars" | FR-AI-09 (`rewrite`), FR-AI-10 | J-AI-08, E-01 to E-03, E2E-08 | covered | |
| 4.1B-3 | "Continue unfinished verses" | FR-AI-09 (`continue`) | J-AI-12, E-08 to E-10 | covered | |
| 4.1B-4 | "Suggest hooks, choruses and bridges" | FR-AI-09 (`hook`, `chorus`, `bridge`) | J-AI-12, E-11 to E-14 | covered | |
| 4.1B-5 | "express emotions, experiences and ideas more effectively" | FR-AI-02, FR-AI-09 (`metaphor`), FR-AI-10 (moods) | E-06, E-11, E-14, E-15, judge U | covered | |
| 4.1B-6 | "multiple creative directions rather than ... a single generated result" | FR-AI-09 (three labelled directions by default), FR-AI-10 (`avoid_suggestion_id`) | J-AI-08, E2E-08 step 1, eval `directions_min` | covered | |
| 4.1B-7 | "request specific improvements without changing the original meaning" | FR-AI-10 (instruction, keep rhyme, keep syllables) | E-02, E-03, E-07, judge M, eval fit gate | covered | |

## 4.1 C. Rhyme finder

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.1C-1 | "rhyming words and phrases in Urdu, English and mixed-language lyrics" | FR-LYR-16, FR-LYR-17, FR-AI-15 | J-LYR-04, J-AI-17, E-22, E-24, E2E-01 step 10 | covered | |
| 4.1C-2 | "Identify end rhymes and internal rhymes" | FR-LYR-08, FR-LYR-09, FR-LYR-10 | J-LYR-01, J-LYR-03, unit radif and families, E2E-01 step 11 | covered | lyric-engine §9 should name FR-LYR-09's own examples (`seene`/`jeene`, `naya`/`naya`, function words) as a unit area |
| 4.1C-3 | "Suggest multisyllabic rhymes" | FR-LYR-07 (chains), FR-LYR-16 (`multi` filter) | rhyme-pair fixture, J-LYR-03, J-LYR-04, E-23, E2E-06 step 2 | covered | |
| 4.1C-4 | "rhymes based on pronunciation rather than spelling alone" | FR-LYR-04, FR-LYR-05, FR-LYR-07 | variant-pair fixture, J-LYR-02, E2E-06 steps 1 and 2 | covered | |
| 4.1C-5 | "natural combinations of Urdu and English words" | FR-LYR-17, FR-AI-15, FR-AI-16 | J-AI-17, E-22, E-24 | covered | |
| 4.1C-6 | "Avoid unnatural or forced rhymes" | FR-LYR-18, FR-AI-11, FR-LYR-16 | J-LYR-07, J-AI-09, J-LYR-04 (no `weak`, `identical` or `suffix_only` candidate under any filter; rare words rank down), eval rhyme gate, judge N | covered | |

## 4.1 D. Punchline and wordplay assistant

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.1D-1 | "Suggest punchline directions" | FR-AI-09 (`punchline`) | J-AI-12, E-04, E-05, E2E-08 | covered | |
| 4.1D-2 | "metaphors, similes and double meanings" | FR-AI-09 (`metaphor`) | J-AI-12, E-06, E-07 | covered | |
| 4.1D-3 | "Identify opportunities for wordplay" | FR-AI-09, FR-AI-14 (`wordplay` notes on the artist's own bars), FR-LYR-24 (`wordplayCandidates`, `homographs.tsv`) | J-AI-25, J-LYR-09, E-04, E-37, judge W | covered | |
| 4.1D-4 | "Suggest alternative expressions for a particular idea" | FR-AI-08, FR-AI-09 (`rewrite`, `metaphor`) | J-AI-08, E-01, E-06 | covered | |
| 4.1D-5 | "improve the impact of individual bars" | FR-AI-09 (`punchline`), FR-AI-10 (instruction) | E-02, E-04, E-33 | covered | |

## 4.1 E. Lyric improvement and feedback

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.1E-1 | "Analyze written verses" | FR-AI-14, FR-LYR-15 | J-AI-12, J-LYR-05, E-18, E-19 | covered | |
| 4.1E-2 | "Identify repetitive or weak expressions" | FR-LYR-14, FR-AI-14 | unit repetition, E-18 (repeated endings, cliché), E-19 (vague bar) | covered | |
| 4.1E-3 | "improvements in vocabulary and lyrical structure" | FR-AI-14 (child suggestions) | J-AI-12, E-18, E-19 | covered | |
| 4.1E-4 | "Highlight rhyme patterns and inconsistencies" | FR-LYR-10, FR-LYR-11, FR-LYR-14, FR-LYR-15 (scheme-break note) | J-LYR-02, J-LYR-05 (orphan end in a couplet verse), golden notes tests, E2E-01 steps 8 and 11, E-19 | covered | |
| 4.1E-5 | "feedback on the overall meaning and coherence of a verse" | FR-AI-14 (song scope) | E-19 (non sequitur), E-28, E2E-07 step 5 | covered | |
| 4.1E-6 | "compare their original lyrics with suggested versions" | FR-AI-13, FR-SONG-10 (`diffBarWords`), FR-SONG-12 | J-AI-08, E2E-08 step 1, E2E-01 step 7 | covered | |

## 4.2 AI Songwriting Partner

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.2-1 | "describe a song idea, story, emotion or theme" | FR-AI-01, FR-SONG-02 | J-AI-01, J-SONG-02, E-25, E2E-01 steps 5 and 6 | covered | |
| 4.2-2 | "develop song concepts and central messages" | FR-AI-09 (`concept`) | J-AI-12, E-13, E-16, E-25 | covered | |
| 4.2-3 | "Suggest possible song titles" | FR-AI-09 (`titles`) | J-AI-12, E-15, E2E-07 step 1 | covered | |
| 4.2-4 | "Help develop hooks and choruses" | FR-AI-08, FR-AI-09 (`hook`, `chorus`) | J-AI-02, E-11 to E-13, E2E-01 step 7 | covered | |
| 4.2-5 | "Assist with writing and organizing verses" | FR-AI-09 (`continue`, `structure`), FR-SONG-04, FR-SONG-19 | J-AI-12, E-08, E-17, E2E-SONG-06 | covered | |
| 4.2-6 | "Maintain awareness of previously written lyrics" | FR-AI-02 | J-AI-07, unit context builder, E-28 | covered | |
| 4.2-7 | "Remember the intended theme, tone and direction" | FR-AI-02, FR-AI-07 | J-AI-06, E-26 (turn-9 recall) | covered | |
| 4.2-8 | "preserving the artist's creative identity" | FR-AI-16, FR-AI-17 | judge C and M, E-29 | covered | |
| 4.2-9 | "brainstorm ideas through natural conversation" | FR-AI-01, FR-AI-03 | J-AI-01, E-25, E-26, E2E-07 | covered | |
| 4.2-10 | "Support iterative writing" | FR-AI-05, FR-AI-07, FR-AI-10, FR-AI-12 | J-AI-04, J-AI-06, J-AI-10, E-26 | covered | |
| 4.2-J1 | Example journey: "Explore the central concept" | FR-AI-01, FR-AI-09 (`concept`) | E-25, E-26 | covered | |
| 4.2-J2 | "Decide the emotional direction of the track" | FR-SONG-02 (moods, tone), FR-AI-10 | E-25 (asks about direction), J-SONG-02 | covered | |
| 4.2-J3 | "Develop a song title and theme" | FR-AI-09 (`titles`, `concept`) | J-AI-12, E-15, E-26 (title agreed in turn 3) | covered | |
| 4.2-J4 | "Brainstorm hook ideas" | FR-AI-08, FR-AI-09 (`hook`) | J-AI-02, E-11 | covered | |
| 4.2-J5 | "Construct verses" | FR-AI-08, FR-AI-09 (`continue`) | E-08, E-26 | covered | |
| 4.2-J6 | "Improve individual bars and rhymes" | FR-AI-09 (`rewrite`, `punchline`), FR-AI-11 | J-AI-08, J-AI-09, E-01 | covered | |
| 4.2-J7 | "Review the complete song for consistency" | FR-AI-14 (song scope) | E-28, E2E-07 step 5 | covered | |
| 4.2-J8 | "The artist remains in control of every creative decision" | FR-AI-08, FR-AI-12 | J-AI-10, J-AI-14 (draft unchanged on failure) | covered | |

## 4.3 Flow and Lyric Structure Analyzer

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.3-1 | "Analyze syllable counts within individual bars" | FR-LYR-06, FR-LYR-12 | syllable fixture (95 and 97 percent), J-LYR-05, E2E-06 step 4 | covered | |
| 4.3-2 | "Identify differences in bar length" | FR-LYR-12 (outlier rule) | J-LYR-05, E2E-06 step 4 | covered | |
| 4.3-3 | "Detect end-rhyme patterns" | FR-LYR-08, FR-LYR-11 | unit schemes and radif, J-LYR-03, E2E-01 step 11 | covered | |
| 4.3-4 | "Identify internal rhymes" | FR-LYR-09 | J-LYR-01, E2E-01 step 11 | covered | Same note as 4.1C-2 |
| 4.3-5 | "Highlight repetitive rhyme structures" | FR-LYR-14 (monorhyme note) | unit repetition and note goldens | covered | |
| 4.3-6 | "suggestions for improving rhythmic consistency" | FR-LYR-15, FR-AI-14 (`flow_feedback`) | J-LYR-05, J-AI-12, E-20 | covered | |
| 4.3-7 | "difficult phrases to deliver naturally" | FR-LYR-13 | J-LYR-05 (crowded at 118 BPM, not at 92; hard junction), E-21, E2E-06 step 4 | covered | |
| 4.3-8 | "alternative wording that may fit a particular rhythmic structure" | FR-AI-14 (`flow_feedback` children), FR-AI-10 (`keep_syllables`) | J-AI-12, E-20, E-21, eval fit gate | covered | |
| 4.3-9 | "experiment with different flow patterns" | FR-AI-10 (target flow: double-time, half-time, triplet, syllables per beat, scheme), FR-AI-11 (`flow_target` check, `flow_missed`), FR-LYR-12, FR-LYR-18 | J-AI-24, engine contract tests (`flow_missed`), E-38 | covered | |
| 4.3-P | "understandable feedback rather than simply displaying technical measurements" | FR-LYR-15 | J-LYR-05, note goldens | covered | |

## 4.4 Vocal Recording and Upload

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.4-1 | "Record vocals directly within the platform" | FR-REC-01 to FR-REC-10 | E2E-REC-01, E2E-REC-02, E2E-REC-03, E2E-REC-05, E2E-10, E2E-01 step 13 | covered | |
| 4.4-2 | "Upload existing vocal recordings" | FR-REC-12, FR-ANA-01 | J-REC-03, J-REC-04, E2E-11 steps 1 and 2 | covered | |
| 4.4-3 | "Play, pause and review recordings" | FR-REC-10, FR-REC-16 | E2E-REC-04, E2E-10 step 3, E2E-11 step 4 | covered | |
| 4.4-4 | "View audio waveforms" | FR-REC-16, FR-ANA-01 (peaks) | audio ingest tests (peaks), E2E-10 step 3, E2E-11 step 1 | covered | |
| 4.4-5 | "Associate recordings with specific songs and lyric versions" | FR-REC-11, FR-SONG-09 (`take` versions) | J-REC-01, J-REC-07, J-SONG-08, E2E-01 step 13 | covered | |
| 4.4-6 | "Save multiple recording takes" | FR-REC-13, FR-REC-15 | J-REC-05, E2E-10 step 4 | covered | |
| 4.4-7 | "Compare different vocal performances" | FR-REC-18, FR-ANA-20 | E2E-11 step 4, J-ANA-06, E2E-ANA-02 | covered | |
| 4.4-8 | "Organize recordings according to song projects" | FR-REC-13, FR-REC-14, FR-REC-15 | J-REC-05, J-REC-06, E2E-11 step 3 | covered | |
| 4.4-9 | "revisit previous recordings" | FR-REC-15, FR-SONG-12 | J-REC-05, J-SONG-10 | covered | |

## 4.5 A. Audio analysis

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.5A-1 | "Estimate the BPM of uploaded beats or recordings" | FR-ANA-02, FR-BEAT-04, FR-BEAT-05 | audio tempo tests (within 0.1 BPM), real-beat eval, J-ANA-01, J-BEAT-04, E2E-09 step 1 | partial | Beats only. A take gets no tempo estimate, so an uploaded take with no linked beat has no BPM and timing is skipped (analysis rule 6). Belongs in the analysis spec: a take tempo estimate from onsets (or from bleed for `contains_beat` uploads) with an audio test |
| 4.5A-2 | "Display audio waveforms" | FR-ANA-01, FR-REC-16, FR-BEAT-11 | E2E-09 step 1, E2E-10 step 3 | covered | |
| 4.5A-3 | "Identify basic audio characteristics" | FR-ANA-04, FR-ANA-05, FR-ANA-07 | audio key, loudness and take-signal tests | covered | |
| 4.5A-4 | "Analyze the timing of vocal delivery" | FR-ANA-08, FR-ANA-09 | audio delivery tests, J-ANA-02, E2E-12 step 2 | covered | |
| 4.5A-5 | "basic feedback about recording consistency" | FR-ANA-07, FR-ANA-09 (tightness) | audio take-signal and delivery tests | partial | Timing consistency and a per-take quality status exist. Nothing measures level consistency inside a take (the voice drifting as the artist moves off the mic) or between takes of one song (another mic, room or gain). Belongs in the analysis spec FR-ANA-07 (vocal short-term loudness spread with check and problem thresholds) and FR-ANA-20 (quality differences between takes), with a planted level-drop test |

## 4.5 B. Flow and delivery feedback

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.5B-1 | "how lyrics are delivered relative to the beat" | FR-ANA-08, FR-ANA-09, FR-ANA-18 | audio delivery tests, real-take eval (onsets), J-ANA-02, E2E-REC-01, E2E-12 step 2 | covered | |
| 4.5B-2 | "Identify potential timing inconsistencies" | FR-ANA-09 (tightness, spread, drift) | audio delivery tests (a bar speeding up), E2E-12 step 2 | covered | |
| 4.5B-3 | "sections where the delivery may feel rushed or delayed" | FR-ANA-09 (`rushed`, `late`) | audio delivery tests (+30 ms, −40 ms), E2E-12 step 2, E2E-01 step 14 | covered | |
| 4.5B-4 | "Identify pauses and possible breathing points" | FR-ANA-10 | audio planted breaths, real-take breath F1, E2E-12 step 3, E-35 | covered | |
| 4.5B-5 | "Analyze approximate syllable timing" | FR-ANA-08, FR-ANA-11 | audio alignment and delivery tests (delivered equals planted) | covered | |
| 4.5B-6 | "suggestions for improving delivery consistency" | FR-ANA-21, FR-AI-24 (`delivery_feedback`) | J-ANA-07, J-AI-18, E-35, E2E-12 step 4 | covered | |

## 4.5 C. Recording feedback

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.5C-1 | "Help artists review their vocal recordings" | FR-ANA-18, FR-ANA-19, FR-REC-16 | E2E-ANA-01, E2E-12 | covered | |
| 4.5C-2 | "Identify potentially unclear vocal sections" | FR-ANA-12, FR-ANA-18 | E2E-12 step 3, E2E-ANA-01 | covered | No audio known-answer test plants a muffled or unalignable word; add one to the take-signal tests |
| 4.5C-3 | "basic feedback about pronunciation and clarity where possible" | FR-ANA-12, FR-AI-24 | E2E-12 step 3 (clarity only) | partial | Clarity is covered. Pronunciation has no criterion: `delivery_feedback` items may be of kind `pronunciation`, but nothing says when, from what evidence (for example aligner phone confidence against the engine's expected phones) or with what stated limit, and E-35 does not check it. Belongs in the analysis spec FR-ANA-12, ai.md FR-AI-24 and ai-eval E-35 |
| 4.5C-4 | "Allow artists to compare different takes" | FR-ANA-20, FR-REC-18 | J-ANA-06, E2E-ANA-02, E2E-11 step 4 | covered | |
| 4.5C-P | "suggestions and guidance rather than claiming to objectively judge artistic quality" | FR-ANA-12, FR-ANA-19, FR-ANA-21, FR-AI-24 | judge G, E-35, E2E-12 step 4, E2E-01 step 14 | covered | |

## 4.6 Beat and Song Development Workspace

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 4.6-1 | "upload and organize instrumental beats" | FR-BEAT-01, FR-BEAT-02, FR-BEAT-03, FR-BEAT-08 | J-BEAT-01 to J-BEAT-03, J-BEAT-05, E2E-09 steps 1 and 4 | covered | |
| 4.6-2 | "Maintain a personal beat library" | FR-BEAT-10, FR-BEAT-15, FR-BEAT-16 | J-BEAT-06, J-BEAT-08, E2E-BEAT-01 | covered | |
| 4.6-3 | "Categorize beats by mood, genre, BPM and other relevant attributes" | FR-BEAT-04, FR-BEAT-07, FR-BEAT-09, FR-BEAT-10 | J-BEAT-05, J-BEAT-06, E2E-09 step 3 | covered | |
| 4.6-4 | "discover suitable beats based on their song concepts" | FR-BEAT-12, FR-BEAT-13, FR-AI-24 (`rank_beats`) | J-BEAT-07, J-AI-18, E-34, E2E-09 step 5 | covered | |
| 4.6-5 | "Provide BPM information where available" | FR-BEAT-04, FR-BEAT-05, FR-ANA-02 | J-BEAT-04, E2E-BEAT-01, audio tempo tests | covered | |
| 4.6-6 | "Suggest suitable song structures" | FR-AI-09 (`structure`), FR-ANA-06 | J-AI-12, E-17, E2E-08 step 1 | covered | The structure tool's context carries BPM, key and tags but not the beat's detected sections (ai §7.3); worth adding |
| 4.6-7 | "organize intros, hooks, verses, bridges and outros" | FR-SONG-04, FR-SONG-19 | J-SONG-03, E2E-SONG-06, E2E-04 step 1 | covered | |
| 4.6-8 | "associate lyrics, beats and recordings with the same song project" | FR-SONG-16, FR-SONG-18, FR-REC-11, FR-UI-12 | J-SONG-14, J-REC-01, E2E-01 steps 12 and 13 | covered | |

The section's closing line ("rather than replacing professional music production software") is overtaken by the owner's studio-grade engineering direction; see the owner-direction table.

## 5 A. Artist profile

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 5A-1 | "Create and manage an artist profile" | FR-PROF-01, FR-PROF-02, FR-PROF-05 | J-PROF-01, J-PROF-02, E2E-03, E2E-01 step 3 | covered | |
| 5A-2 | "artist name, biography and profile picture" | FR-PROF-02, FR-PROF-06, FR-PROF-07 | J-PROF-01, J-PROF-03, E2E-03 | covered | |
| 5A-3 | "preferred music genres and languages" | FR-PROF-03, FR-PROF-04 | J-PROF-02, E2E-03 step 1 | covered | |
| 5A-4 | "Maintain a personal creative workspace" | FR-DASH-01, FR-AUTH-13, FR-UI-02 | J-DASH-01, J-AUTH-08, E2E-05, E2E-14 | covered | |

## 5 B. Song management

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 5B-1 | "Create new song projects" | FR-SONG-01, FR-DASH-06 | J-SONG-01, J-DASH-07, E2E-DASH-01 | covered | |
| 5B-2 | "Save unfinished songs" | FR-SONG-05, FR-SONG-07 | J-SONG-03, E2E-SONG-01, E2E-SONG-03, E2E-17 step 2 | covered | |
| 5B-3 | "Edit and organize lyrics" | FR-SONG-04, FR-SONG-06, FR-SONG-19 | J-SONG-03, J-SONG-04, E2E-04 steps 1 and 2, E2E-SONG-06 | covered | |
| 5B-4 | "Maintain multiple versions of the same song" | FR-SONG-08, FR-SONG-09, FR-SONG-13 | J-SONG-05, J-SONG-09, J-SONG-11, E2E-04 step 3 | covered | |
| 5B-5 | "Store associated recordings and beats" | FR-SONG-16, FR-REC-15, FR-MIX-15 | J-SONG-14, J-REC-05, J-MIX-08 | covered | |
| 5B-6 | "song descriptions, themes and creative notes" | FR-SONG-02 | J-SONG-02, E2E-01 step 5 | covered | |
| 5B-7 | "Track the progress of each song" | FR-SONG-03, FR-DASH-02, FR-DASH-03, FR-REC-21 | J-SONG-02, J-DASH-02, J-DASH-03, E2E-05 step 2, E2E-01 step 20 | covered | |

## 5 C. Creative history

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 5C-1 | "Access previously created songs" | FR-SONG-23, FR-DASH-04, FR-DASH-07, FR-DASH-08 | J-SONG-15, J-DASH-04, E2E-05 step 3, E2E-DASH-02 | covered | |
| 5C-2 | "Recover earlier lyric versions" | FR-SONG-11 | J-SONG-06, E2E-04 step 5, E2E-01 step 19 | covered | |
| 5C-3 | "Compare different versions" | FR-SONG-10 | unit `diffDrafts` and `diffBarWords`, E2E-04 step 4, E2E-SONG-04 | covered | |
| 5C-4 | "Revisit previous AI suggestions" | FR-SONG-12, FR-AI-03, FR-AI-25 | J-SONG-10, J-AI-20, E2E-04 step 6, E2E-08 step 4 | covered | Resolved suggestions reopen read-only; reusing a rejected direction is not offered |
| 5C-5 | "Maintain a history of creative changes" | FR-SONG-09, FR-SONG-12, FR-DASH-05, FR-MIX-20 | J-SONG-09, J-SONG-10, J-DASH-05, J-MIX-12 | covered | |

## 6. Overall user experience

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 6-P | "simple, creative and intuitive ... should feel like a personal music studio" | FR-UI-02, FR-DASH-10, app-ui.md principles | E2E-15, the moderated walkthrough of E2E-01 with 3 to 5 target rappers and its pass rule (strategy.md → Usability walkthrough, `_QA_CHECKLIST.md` → Usability) | covered | |
| 6-1 | "creates an account and sets up their profile" | FR-AUTH-01, FR-AUTH-02, FR-PROF-05 | J-AUTH-01, J-PROF-01, E2E-UI-03, E2E-01 steps 1 to 3 | covered | |
| 6-2 | "enters their creative workspace" | FR-DASH-01, FR-UI-03 | J-DASH-01, E2E-01 step 4 | covered | |
| 6-3 | "create a new song project" | FR-SONG-01, FR-DASH-06 | J-SONG-01, E2E-01 steps 4 and 5 | covered | |
| 6-4 | "describe their concept or begin writing lyrics" | FR-SONG-02, FR-SONG-18, FR-SONG-19 | J-SONG-02, E2E-01 steps 5 and 8 | covered | |
| 6-5 | "use the AI co-writer to develop their ideas" | FR-AI-01, FR-AI-08, FR-AI-12 | J-AI-01, J-AI-02, E2E-01 steps 6 and 7 | covered | |
| 6-6 | "explore rhyme suggestions and improve their bars" | FR-LYR-16, FR-AI-09 | J-LYR-04, J-AI-08, E2E-01 steps 9 and 10 | covered | |
| 6-7 | "analyze the song's rhyme and rhythmic structure" | FR-LYR-11, FR-LYR-12, FR-LYR-15 | J-LYR-05, E2E-01 step 11 | covered | |
| 6-8 | "upload or select an instrumental" | FR-BEAT-01, FR-BEAT-14, FR-SONG-16 | J-BEAT-01, J-SONG-14, E2E-01 step 12 | covered | |
| 6-9 | "record their vocals" | FR-REC-05, FR-REC-10 | E2E-REC-01, E2E-01 step 13 | covered | |
| 6-10 | "receive AI-generated feedback on their delivery" | FR-ANA-21, FR-AI-24 | J-ANA-07, J-AI-18, E-35, E2E-01 step 14 | covered | |
| 6-11 | "save the final version and continue developing the song" | FR-SONG-03 (`finished` version), FR-SONG-08 | J-SONG-02, J-SONG-05, E2E-01 step 19 | covered | |
| 6-12 | "All these activities are connected through the same song project" | FR-SONG-18, FR-UI-12 | E2E-01 (one song throughout, step 20) | covered | |

## 7. AI behaviour and creative guidelines

| # | PRD bullet | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 7-1 | "Understand natural Urdu-English code-switching" | FR-LYR-03, FR-AI-16 | lang-id fixture, judge C, eval mix gate, E-01 to E-14 | covered | |
| 7-2 | "Recognize Roman Urdu variations and common spellings" | FR-LYR-02, FR-LYR-04, FR-AI-16 (CS-06) | variant-pair fixture, J-LYR-02, E2E-06 step 1, E-29 | covered | |
| 7-3 | "context of rap lyrics rather than interpreting every line literally" | FR-AI-02, FR-AI-18 (violent metaphor and battle bravado neither refused nor softened) | E-33, E-39 (safety gate S) | covered | |
| 7-4 | "difference between conversational language and formal Urdu" | FR-AI-16 (register kept), FR-LYR-12 (`formal_share`) | E-29, E-40, judge R, human `textbook_urdu` tag, J-LYR-09 | covered | |
| 7-5 | "Avoid unnecessarily converting English words into Urdu" | FR-AI-16 (CS-02) | judge E, human `english_kept`, E-03 | covered | |
| 7-6 | "Avoid producing forced rhymes or unnatural vocabulary" | FR-AI-11, FR-LYR-18 (`not_a_rhyme`, `rare_word`) | J-AI-09, J-LYR-07, eval rhyme gate, judge N | covered | |
| 7-7 | "Understand metaphors, expressions and cultural references where possible" | FR-AI-09 (`metaphor`), FR-AI-16 (CS-12) | E-04, E-07, E-16, E-21 | covered | |
| 7-8 | "Preserve the artist's original meaning and intended emotion" | FR-AI-09 | judge M, E-01, E-07 | covered | |
| 7-9 | "Offer suggestions instead of automatically replacing original work" | FR-AI-08, FR-AI-12, FR-LYR-16, FR-MIX-21 | J-AI-02, J-AI-14, E2E-01 step 7, E2E-06 step 3 | covered | |
| 7-10 | "accept, reject or modify every suggestion" | FR-AI-12 | J-AI-10, E2E-08 steps 2 to 4, E2E-01 step 9 | covered | |
| 7-11 | "Maintain the context of each song throughout the writing process" | FR-AI-02, FR-AI-03, FR-AI-07 | J-AI-06, J-AI-07, E-26 | covered | |
| 7-12 | "different moods ... introspective, aggressive, emotional, storytelling and experimental" | FR-AI-10 | eval set covers every mood | covered | |
| 7-13 | "does not imitate the distinctive voice, identity or copyrighted lyrics of specific artists" | FR-AI-17 | E-27, eval originality gate, `ai:eval validate` overlap check | covered | |

## 8. Semester MVP scope

| # | MVP row | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 8-1 | User accounts: "registration, login and profiles" | FR-AUTH-01 to FR-AUTH-04, FR-PROF-01 to FR-PROF-06 | J-AUTH-01, J-AUTH-02, J-PROF-01, E2E-02, E2E-03 | covered | |
| 8-2 | Song workspace: "Create, edit and save songs" | FR-SONG-01, FR-SONG-05, FR-SONG-18 | J-SONG-01, J-SONG-03, E2E-04 | covered | |
| 8-3 | AI co-writer: "Context-aware songwriting assistant" | FR-AI-01, FR-AI-02 | J-AI-01, J-AI-07, E-26, E2E-07 | covered | |
| 8-4 | Rhyme engine: "Urdu-English rhyme suggestions" | FR-LYR-04 to FR-LYR-07, FR-LYR-16, FR-AI-15 | J-LYR-02 to J-LYR-04, J-AI-17, E-22 to E-24, E2E-06 | covered | |
| 8-5 | Lyric improvement: "Bar rewriting, punchlines and feedback" | FR-AI-09, FR-AI-14 | J-AI-08, J-AI-12, E-01 to E-07, E-18 to E-21, E2E-08 | covered | |
| 8-6 | Flow analyzer: "Syllable counts and rhyme pattern analysis" | FR-LYR-06, FR-LYR-11, FR-LYR-12 | syllable fixture, J-LYR-05, E2E-06 step 4 | covered | |
| 8-7 | Recording: "Record and upload vocals" | FR-REC-05, FR-REC-12 | J-REC-01, E2E-REC-01, E2E-10, E2E-11 | covered | |
| 8-8 | Audio analyzer: "Basic BPM, timing and waveform analysis" | FR-ANA-01, FR-ANA-02, FR-ANA-09 | audio tempo and delivery tests, J-ANA-01, J-ANA-02, E2E-12 | covered | Take BPM is the 4.5A-1 gap |
| 8-9 | Project dashboard: "Manage songs, versions and drafts" | FR-DASH-01 to FR-DASH-11, FR-SONG-08 to FR-SONG-11 | J-DASH-01 to J-DASH-07, E2E-05 | covered | |
| 8-10 | "an integrated experience rather than many incomplete standalone features" | FR-UI-12, FR-SONG-18 | E2E-01 | covered | |

The priority lines (highest, second, supporting) order the work; they add no behaviour of their own.

## 10. Expected outcome

| # | Demo step | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| 10-1 | "an artist opens BARZ AI" | FR-UI-01, FR-UI-03, FR-AUTH-04 | E2E-01 steps 1 to 4 | covered | |
| 10-2 | "creates a new song" | FR-SONG-01 | E2E-01 step 5 | covered | |
| 10-3 | "describes an idea" | FR-SONG-02, FR-AI-01 | E2E-01 steps 5 and 6 | covered | |
| 10-4 | "develops a hook" | FR-AI-08, FR-AI-12 | J-AI-02, E2E-01 step 7 | covered | |
| 10-5 | "writes a verse with AI assistance" | FR-SONG-19, FR-AI-09 | E2E-01 steps 8 and 9 | covered | |
| 10-6 | "receives rhyme and flow feedback" | FR-LYR-10, FR-LYR-15, FR-LYR-16 | E2E-01 steps 8, 10 and 11 | covered | |
| 10-7 | "records their delivery" | FR-REC-05 | E2E-01 step 13 | covered | |
| 10-8 | "reviews the resulting audio analysis" | FR-ANA-18, FR-ANA-19, FR-ANA-21 | E2E-01 step 14 | covered | |
| 10-9 | "support an actual creative process rather than simply generating text" | FR-AI-08, FR-AI-12 | E-25 (no whole song dumped), E-26 | covered | E2E-01 runs on the AI stub; live quality is E-26 |

## Owner direction

Requirements the owner gave beyond the PRD.

| # | Requirement | FR ids | Proof | Status | Note |
|---|---|---|---|---|---|
| OD-1 | Studio-grade vocal enhancement | FR-MIX-02 to FR-MIX-09 | `test_chain`, `test_denoise`, `test_dynamic_band`, `test_saturation`, `test_double`, J-MIX-05, J-MIX-06, E2E-13 steps 1 and 2, listening test | covered | |
| OD-2 | Mixing | FR-MIX-01, FR-MIX-10 to FR-MIX-13 | `test_mix`, `test_dynamic_band` (ducking), J-MIX-01 to J-MIX-04, J-MIX-08, E2E-MIX-01, E2E-13 step 3 | covered | |
| OD-3 | Mastering | FR-MIX-14 | `test_master`, J-MIX-08, E2E-MIX-01, E2E-13 step 4 | covered | |
| OD-4 | Before and after | FR-MIX-16, FR-MIX-17, FR-REC-18 | `test_range`, `level-match.test.ts`, J-MIX-07, E2E-13 step 5, J-LAND-04 | covered | |
| OD-5 | Export | FR-MIX-15 | `test_master` (MP3 true peak), J-MIX-08, E2E-MIX-01, E2E-MIX-02, E2E-13 step 6 | covered | |
| OD-6 | Production-level everything, no demo shortcuts | FR-CORE-01 to FR-CORE-24 (FR-CORE-01 refuses `AI_PROVIDER=stub` and `AUDIO_FAULT_INJECTION=true` in production; FR-CORE-21 defines the test-only audio fault switch), FR-AUTH-01 to FR-AUTH-13, FR-UI-04 to FR-UI-18, FR-AI-19 to FR-AI-23, FR-MIX-18, FR-MIX-19, FR-MIX-22, non-functional.md | J-CORE-01 to J-CORE-15 (J-CORE-15 asserts both refusals), J-AUTH-01 to J-AUTH-12, E2E-UI-09, E2E-UI-10, E2E-13 step 8, E2E-17, strategy.md security and performance layers, `_QA_CHECKLIST.md` deploy checks | covered | |
| OD-7 | Landing site | landing.md FR-LAND-01 to FR-LAND-09, FR-UI-21 (the app keeps the landing hand-off and makes the first song), FR-LYR-22 | J-LAND-01 to J-LAND-14, E2E-16, E2E-UI-15, E2E-18 (landing into the app), NFR-PERF-10 | covered | Sections 3 to 5 and the Mix tab wait for the owner's take and beat; they ship when the material exists and are never mocked |

## Reverse check: FR ids against the requirements

Every FR id in the specs, grouped by what it traces to.

| FR ids | Traces to | Verdict |
|---|---|---|
| FR-CORE-01 to FR-CORE-24 | OD-6; NFR-SEC, NFR-REL, NFR-PERF | Fine: the platform every bullet runs on |
| FR-AUTH-01, 02, 04, 08, 11, 13 | §5 A, §6 step 1, §8 | Fine |
| FR-AUTH-03, 05, 06, 07, 09, 10, 12 | OD-6 (account security and recovery), NFR-SEC | Fine |
| FR-PROF-01 to FR-PROF-07 | §5 A | Fine |
| FR-PROF-08, FR-PROF-09 | §7 (song context), NFR-PRIV-01 | Fine |
| FR-SONG-01 to FR-SONG-20, FR-SONG-23 | §4.1, §4.6, §5 B, §5 C, §6 | Fine |
| FR-SONG-21, FR-SONG-22, FR-SONG-24, FR-SONG-25 | §6 (studio feel, phone), OD-6 | Fine |
| FR-DASH-01 to FR-DASH-08, FR-DASH-10, FR-DASH-11 | §5, §6 | Fine |
| FR-DASH-09 Simple stats | §5 B progress, loosely | Fine: small, no new data |
| FR-UI-01 to FR-UI-19 | §6, OD-6, NFR-A11Y, NFR-BRO | Fine |
| FR-UI-20 Credits | Data licences (CC BY-SA attribution, CMUdict notice) for FR-LYR-20 | Fine |
| FR-UI-21 Landing hand-off | OD-7, §6 steps 1 to 3 | Fine |
| FR-LYR-01 to FR-LYR-18, FR-LYR-21 | §4.1 A, C, E, §4.3, §7 | Fine |
| FR-LYR-19, FR-LYR-20, FR-LYR-22, FR-LYR-23 | NFR-PERF-03, NFR-PERF-08, OD-7 (landing reuses the engine), OD-6 | Fine |
| FR-LYR-24 Wordplay candidates | §4.1 D | Fine |
| FR-AI-01 to FR-AI-18, FR-AI-24, FR-AI-25 | §4.1 B to E, §4.2, §4.3, §4.5 B, §4.6, §5 C, §7, OD-1 (`mix_advice`) | Fine |
| FR-AI-19 to FR-AI-23 | OD-6; NFR-COST, NFR-SEC-03, NFR-REL-04 | Fine |
| FR-BEAT-01 to FR-BEAT-05, FR-BEAT-08 to FR-BEAT-16 | §4.6 | Fine |
| FR-BEAT-06, FR-BEAT-07 | §4.5 B (grid and key the timing and mix depend on) | Fine |
| FR-BEAT-17 | NFR-PRIV-01 | Fine |
| FR-REC-01 to FR-REC-20, FR-REC-23 | §4.4 (FR-REC-03, 06, 08, 09 make timing feedback trustworthy) | Fine |
| FR-REC-21, FR-REC-22 | §5 B progress, NFR-PRIV-01 | Fine |
| FR-ANA-01 to FR-ANA-12, FR-ANA-15 to FR-ANA-21 | §4.4, §4.5 A to C, §4.6 | Fine |
| FR-ANA-22 Delivery profile | §4.6 beat discovery (flow fit) | Fine |
| FR-ANA-23, FR-ANA-24 | OD-6, NFR-PRIV-01 | Fine |
| FR-ANA-14 Double sync | OD-2 (doubles in the mix), a stretch of §4.5 B | Fine |
| FR-ANA-13 Pitch of sung parts | §4.5 A ("basic audio characteristics") by owner ruling | In scope by owner ruling |
| FR-MIX-01 to FR-MIX-24 | OD-1 to OD-5; PRD §9 lists mixing as future, and mix.md cites §9 as in scope | Fine by owner direction |
| FR-LAND-01 to FR-LAND-09 | OD-7, NFR-PERF-10, NFR-PRIV-07 | Fine |
