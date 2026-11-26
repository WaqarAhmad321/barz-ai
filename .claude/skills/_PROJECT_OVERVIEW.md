# Project overview

## What BARZ AI is

A personal recording studio and co-writer for independent rappers, built first for Pakistani artists who write in Roman Urdu mixed with English and Punjabi. It helps the artist write, never writes for them: every AI line is a suggestion the artist accepts, edits or rejects.

## Who uses it

One kind of account: the artist. Every song, beat, take and mix belongs to exactly one artist and is private to them. There is no admin UI in the MVP; operators work through the database and logs.

## The core journey (PRD §6, §10)

1. Sign up, verify email, set up the artist profile.
2. Create a song and describe the idea (theme, mood, tone).
3. Brainstorm with the co-writer: concept, title, hook.
4. Write verses in the studio editor; rhymes light up by sound as you type; bar tools rewrite, punch up or continue a selected bar.
5. Read the flow panel: syllables per bar, rhyme scheme, internal rhymes, dense bars, with plain notes.
6. Pick or upload a beat; BPM and key are detected.
7. Record takes over the beat (or upload them); latency is compensated so takes sit on the beat.
8. Get delivery analysis: timing against the beat per bar, rushed and late spots, breaths, clarity, with plain feedback.
9. Clean up the vocal, mix it with the beat (main, doubles, ad-libs), master it, compare before and after, export.
10. Save a version; everything stays connected to the song.

## How it fits together

```
browser ──HTTPS──> app.<domain> (Caddy) ──> client (React, static)
                                      └──/api/v1──> server (Express) ──> MongoDB
                                                      │  job worker
                                                      ├──> Claude API (co-writer, tools, feedback)
                                                      └──> audio service (FastAPI, internal) ──> shared storage volume
landing (Next.js) ── links ──> client sign-up
```

- The server is the only thing that talks to MongoDB, Claude and the audio service.
- Heavy work (ingest, analysis, renders) runs in background jobs stored in MongoDB, so it survives restarts.
- The lyric engine is shared TypeScript: the browser uses it for instant highlights; the server uses it to check AI suggestions.

## Product rules that hold everywhere

- The artist's words are never changed without an explicit accept.
- Roman Urdu and English are first-class; Urdu-script lines are saved and shown, with lighter analysis.
- Code-switching stays natural: English words are not translated into Urdu, and suggestions match the artist's mix.
- No imitating a specific artist's voice or reusing their lyrics.
- Feedback is guidance, never a verdict on artistic quality.
- Originals are never overwritten: audio processing writes new renders; lyric changes create versions.
- Private by default: every read and write is scoped to the owner.

## Out of scope for this release

Collaboration and sharing, marketplaces, communities, distribution, beat generation from scratch, video. See PRD §9.
