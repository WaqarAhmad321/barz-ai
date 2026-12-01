# Dashboard: how it works

## What it does

The dashboard is the first screen after sign-in, labelled "Your studio". It shows the artist where every song stands, lets them jump back into the songs they touched last, shows what they did recently, and lets them start or find a song in a couple of keystrokes. It owns no data of its own: it gathers a small summary from the modules that do.

## Who uses it

- The artist, at `/`.
- Nobody else: there is no admin view and no cross-artist data.

## How it works

```mermaid
flowchart LR
  P[Home page /] -->|GET /dashboard| D[dashboard service]
  P -->|GET /songs ?q&status&sort&cursor| S[songs list]
  D --> S1[songs: stats, continue, events, titles]
  D --> R[recordings: take count, recent takes]
  D --> A[ai: kept count, recent kept suggestions]
  D --> M[mix: recent renders by finished_at]
```

Walk-through:
1. The home page asks for two things at once: the summary (`GET /dashboard`) and the first page of the library (`GET /songs`). Each draws its own loading, error and empty state.
2. The summary service calls songs, recordings, ai and mix in parallel. Songs gives counts by status, bars written, the three most recently active songs and its own events (new songs, status changes, named versions). The others give counts and their latest events.
3. Activity from all sources is merged newest first and cut to ten; each item gets its song's title, and items for a song being deleted are dropped.
4. The library is songs' list endpoint with the search text, status chips, archived toggle and sort taken from the URL. Scrolling loads more pages by cursor.
5. Progress on every card is a number songs already stores, so the card and the studio always agree.

## Progress, in plain words

Every song earns points for what exists: 10 for describing the idea, up to 35 for lyrics (full marks at 48 bars), 10 for a beat, 20 for a main take, 10 for a mix and 15 for a master. A finished song shows 100. The next step is the first thing still missing, in the order a song is usually made; lyrics count as done at 16 bars, one full verse. Recordings and mix tell songs when takes, mixes and masters appear or disappear, so the number moves both ways. Exact rules: `docs/specs/dashboard.md` FR-DASH-03.

## Data

None stored. The reads and the indexes they rely on are listed in `docs/specs/dashboard.md` §5; each index belongs to the module that owns the collection.

## Connections

- songs: `list_for_dashboard`, `get_song_stats`, `get_song_titles`, `list_recent_song_events`, and the `GET /songs` / `POST /songs` endpoints the screen calls.
- recordings, ai and mix register a source with `registerDashboardSource(core, "takes" | "suggestions" | "renders", { count?, recent })` (`server/src/modules/dashboard/links.ts`); an unregistered source counts 0 and adds no activity.
- Client: the session query (greeting), the shared query roots (`dashboard`, `songs`) for invalidation. Every edge: [INTERLINKING.md](INTERLINKING.md).

## Key decisions

- Activity is merged when it is read instead of copied into an events collection: nothing to keep in sync, and every source is already indexed by owner and time.
- The library reuses songs' list so search, filter and paging have one implementation and one set of tests.
- Counts by status leave out archived songs, so the chips add up to what is on the artist's desk.
- Copy talks like a studio friend ("You kept a punchline in Dhoka"), never like a report.

## Rules and limits

- Signed-in only; everything is scoped to the requesting artist.
- Summary: at most 3 continue cards and 10 activity items.
- Library: 20 per page by default, 100 at most; search needs 2 to 100 characters.
- Logs hold counts and timings, never titles or lyrics.

## How it is tested

- HTTP journeys `J-DASH-01` to `J-DASH-07` on a real MongoDB replica set, with a second artist whose data must never appear.
- `J-SONG-15` covers the library's search, filter, sort and paging.
- Unit tests: progress weights and next step, activity merge, URL filter parsing, page join.
- Browser journeys (files `e2e/tests/e2e-dash-NN-*.spec.ts`) `E2E-DASH-01` to `E2E-DASH-04`: new artist, search and filters, card actions, phone layout.
- The list and order: [FLOWS.md](FLOWS.md).

## Where the code lives

- `server/src/modules/dashboard/`: the route, `dashboard.service.ts` (the parallel reads and the activity merge, each item checked against the contract) and `links.ts` (the source registry).
- `client/src/features/dashboard/`: the home route, its API fetchers and query options (`api/`), URL filter parsing and page joining (`lib/home-filters.ts`), quick create (`lib/quick-create.ts`, `components/quick-create.tsx`), and the song card with its menu.
- `client/src/shared/lib/song-status.ts`: status names and lines shared with the studio.
- `shared/src/contracts/dashboard.ts`: the summary response schema; list items reuse `shared/src/contracts/songs.ts`.
