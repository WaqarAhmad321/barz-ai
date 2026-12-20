# BARZ AI landing page: design and build spec

**Stage:** copy written, waiting for the owner's sign-off (playbook stage 3). Figma frames (`Desktop 1440`, `Mobile 390`, `Nav open`, both modes) come next; until they exist, this file is the source of truth. Once they do, Figma wins on looks and this file gets fixed.

**Build:** `landing/` in the monorepo (Next.js App Router, Tailwind CSS v4, GSAP with `@gsap/react`, hosted on Vercel; ADR 0010). It never imports from `client/` and never changes the app. It imports the lyric engine from `@barz/shared`, so every rhyme mark on the page is the real engine's output. The brand is [brand.md](brand.md); the rules are `.claude/skills/landing-page-design/RULES.md`.

Hand-offs:

| Action | Opens | Params the app reads |
|---|---|---|
| Write tab "Bars save karo" | `<app>/sign-up?service=write&bars=<text>` | `service`, `bars` |
| Record tab "Record karo" | `<app>/sign-up?service=record&bpm=<60–200>&bars=<text>` | `service`, `bars`, `bpm` |
| Mix tab "Mix karo" | `<app>/sign-up?service=mix` | `service` |
| Closing "Bars save karo" | `<app>/sign-up?service=write&bars=<text>` | `service`, `bars` |
| Nav "Studio kholo" | `<app>/sign-up` | — |
| Nav "Log in" | `<app>/sign-in` | — |

`<app>` comes from `NEXT_PUBLIC_APP_URL`; the build fails without it. The app reads `service` (`write`, `record`, `mix`), `bars` and `bpm` (60–200) on `/sign-up`, keeps the valid ones in session storage, removes them from the address with `history.replaceState`, and creates the first song from them after onboarding ([client.md](../specs/client.md) FR-UI-21). `bars` holds at most 4 bars and 400 characters, line breaks as `\n`.

## Brief

- Visitor comes to: finish the bars they've started and turn them into a track.
- Visitor: an independent rapper, mostly in Pakistan, writing in Roman Urdu mixed with English.
- Services, in the owner's words: Write, Record, Mix. All three hand off to sign-up.
- Fixed brand assets: none existed; the brand is created in [brand.md](brand.md) (wordmark, mark, Archivo and Noto Nastaliq Urdu, kashi-blue accent).
- Real material: no photos, customers or numbers yet. The proof is the product working: real engine output, and (before launch) one real take processed by the real pipeline.
- Sign-off: Waqar Ahmad, the owner. Nobody above him.

## Benchmark notes

- **Benchmark: Ableton Note's product page** (ableton.com/en/note). A music-making app page that talks like a musician and shows the app being used in almost every section.
- **Market leaders: BandLab** (the creator platform most Pakistani artists already know: free studio, mastering) **and Suno** (the AI music leader).
- How it talks: Note's headlines are three to five words in the language of making ("Make new ideas a habit", "Ideas that travel", "Sounds familiar", "Take it further in Live"), second person, verbs like start, play, capture, sketch. It never explains how the app works in a headline. Its weakness is length: 40 to 80 words under most headlines, plus sub-feature lists. We keep its headlines and drop its paragraphs.
- Hero: Note's hero is a sentence and an App Store badge, then a video of the app in use. BandLab's is "The Future of Music. Here Today" with a 19-word line and "Get Started". Suno's is "Make any song you can imagine" with "Create". None of the three lets you do anything in the hero.
- What moves: Note plays short screen recordings of the app with play/pause; BandLab's only working demo is a mastering player with an Original/Mastered toggle; Suno's song cards play previews. Every useful motion is the product making sound or changing.
- Leaves out: Note has no ratings, user counts or written testimonials. BandLab and Suno lean on press logo rows, star ratings, "100 million creators", "#1 AI music app", promo bars and FAQ walls; that is exactly what we can't and won't do (B14, W6).
- What we take: Note's short, making-first headlines; BandLab's before/after player as the market's own proof pattern for mixing; nobody's look.
- Where we beat them: our hero is a working tool. A visitor types a bar and sees their own rhymes light up before signing up.

## The page in one line

One question, **"Bars adhoore?"** (Unfinished bars?), answered by the studio finishing them from a new angle in each section: rhymes by ear, a co-writer that only suggests, delivery on the beat, a clean mix. One song runs through every demo: **"Wohi Log"** (Those same people), about the people who only show up once you've made it (the PRD's own example).

## Project rules

- Follow `RULES.md` in full; these add to it and win on conflict.
- **Kashi blue means the main action** and nothing else: the hero tab's button and the closing button.
- **Rhyme colours are data.** Each colour marks one rhyme family and appears only on rhyme marks and the rhyme finder. They come from the engine, which gives each rhyme sound a stable slot by its vowel (so `-aar` has the same colour in every demo), and only the rhyming part of a word is marked, as in the app. This replaces the kit's single motif colour: rhymes are the core metaphor, and they come in families.
- **Every mark is computed.** Rhyme marks, syllable counts and finder results are produced by `@barz/shared` at build time or in the browser. Nothing in the content file places a mark by hand. When the engine disagrees with an example, the example changes, never the marks.
- **The logo's gold is `rhyme-1`.** The mark shows two bars that rhyme, so it uses the first rhyme colour; there is no separate logo colour.
- **No glows anywhere**, in either mode. In the booth the only light comes from things that are on: the rhyme marks and the one button.
- **No photos and no illustrations.** The product is the picture.
- **`rec` red never appears.** It means "recording" in the app, and nothing records on this page. (Coral, `rhyme-3`, is a rhyme colour and may appear as a mark.)
- **Audio never autoplays**, and before/after is always level-matched so the visitor hears the mix, not the volume.
- **The page speaks Roman Urdu** with the English studio words rappers already use. The page is `lang="ur-Latn"`.
- **The hero's Mix tab holds a listening control, not a form.** A vocal can't be processed before sign-up, so the input is the before/after switch.

## Tokens

### Colour

Values are the brand's ([app-ui.md → Colour](app-ui.md#colour) has every contrast measurement). The page follows the device setting; a switch in the nav overrides it, saved in the browser and applied before first paint.

| Token | Light | Dark | Use |
|---|---|---|---|
| `page` | `#F4F5F7` | `#0E0F12` | Page background |
| `surface` | `#FFFFFF` | `#16181C` | Hero panel, bar box, demo cards |
| `raised` | `#ECEEF1` | `#1F2227` | Rows inside cards, added words in the diff |
| `line` | `#DADDE2` | `#2C3037` | Dividers, card borders |
| `control` | `#7A808B` | `#6E7581` | Input borders, unselected tab outline |
| `ink` | `#111317` | `#EEF0F3` | Headlines, text, selected tab, focus ring |
| `ink-soft` | `#4A505A` | `#A9AFB9` | Lead lines, labels (7.4:1 light, 8.7:1 dark on `page`) |
| `ink-faint` | `#60666F` | `#868D98` | Placeholders, bar numbers, on-beat ticks (5.3:1, 5.7:1) |
| `accent` | `#2E4AE0` | `#4361EE` | Primary buttons only, white text (6.6:1, 5.0:1) |
| `rhyme-1` … `rhyme-10` | see app-ui | see app-ui | Rhyme marks only; the demos use 1 to 3 |
| `timing-early`, `timing-late` | `#1F6FC4`, `#B4530A` | `#6CB6FF`, `#FF9F5A` | Delivery map ticks only |
| `logo` | — | — | None: the wordmark is `ink`; the mark's gold is `rhyme-1` |
| `sky` | — | — | None: no ambient tone |

### Signature effect: rhyme light

The page's one signature is the rhyme mark: a 3px underline under the rhyming part of a word plus a tint behind it (16% light, 22% dark), in the family's colour, text staying `ink`. It appears in both modes, because it is data, not atmosphere. It is the only coloured light on the page besides the button.

- It lights: the hero headline's rhyme ("adh**oore**" / "p**oore**"), the bar box, the rhyme finder, the suggestion card and the "Wohi Log" verse.
- Never on: section headlines other than the hero, body copy, buttons, the nav, the footer.

### Light mode

- Same layout, type and roles; only token values change. Rhyme colours switch to their deeper light values (L4).
- Dark islands: only the logo mark's tile. There are no photos.
- Shadows at a third of dark strength (L6). No glows in either mode.
- Logo on light: the wordmark in `ink` (it is one flat colour already).
- Dark ending: not needed; the closing section sits on `page` like every other section.

### Type

Archivo for everything in Latin script; Noto Nastaliq Urdu loads only if a visitor types Urdu script into the bar box. Both through `next/font/local` from the Fontsource files, with fallback metrics.

| Role | Font | Desktop | Mobile |
|---|---|---|---|
| Hero headline | Archivo width 72%, weight 850, line height 95%, tracking −2% | 112px | 52px |
| Section headline | Archivo width 75%, weight 800, line height 102%, tracking −1.5% | 60px | 36px |
| Lead line and body | Archivo 100%, 400, `ink-soft`, line height 150% | 19px | 16px |
| Bar box and demo lyrics | Archivo 100%, 500, line height 160% | 24px | 19px |
| Data (syllables, BPM, LUFS) | Archivo 85%, 500, tabular figures | 14px | 13px |
| UI, tabs and buttons | Archivo 100%, 600 | 16px | 15px |
| Urdu-script bars | Noto Nastaliq Urdu 400, line height 230% (the whole bar box switches once any line has Urdu script, since a text field has one line height) | 26px | 21px |

The hero headline breaks after the question on purpose: "Bars adhoore?" / "Poore karo." at every width.

### Shape, space, depth

- Radius: 12px rows inside cards, 16px demo cards, 20px hero panel and bar box, full for buttons and tabs.
- Section gap 140px desktop, 72px phone. Side padding 120px desktop, 20px phone. Content 1200px.
- Panel shadow dark `0 40px 80px -20px rgb(0 0 0 / .6)`, light `0 14px 32px -12px rgb(17 19 23 / .16)`. Cards use the surface step and a `line` border, no shadow.
- Ambient glows: none.

## Components

- **Primary button:** `accent` fill, white 600 text, a verb with an object ("Bars save karo"), 52px tall (48px phone), full radius, no shadow, no glow. One per view.
- **Secondary button:** no fill, 1px `control` border, `ink` text. The nav's "Studio kholo".
- **Hero tabs and panels:** three tabs in the owner's words, **Write**, **Record**, **Mix**, as pills above one `surface` panel (ARIA tabs, arrow keys, Home and End; K5). Selected tab `ink` fill with `page` text; others `ink-soft` text with a `line` outline; 44px tall on phones. All three panels stay mounted (K6), and the bars typed in Write are the bars Record measures.
  - **Write:** label "Apne bars" over the bar box, then "Bars save karo".
  - **Record:** label "Beat ka BPM" over a number field (60 to 200) and a "Tap" button for tap tempo; under it each bar from Write with its syllables per beat at that tempo, in the format "Bar 1 · <n> syllables · <n÷4> har beat", computed live. The pace word next to it ("aaram se", "tez", "double-time") comes from the engine's pace rule; if the engine has none, only the number shows. Then "Record karo".
  - **Mix:** play/pause, a "Pehle / Baad" switch and the waveform of the real "Wohi Log" take; "Dono ek jitni awaaz pe" (both at the same loudness) as a quiet note. Then "Mix karo".
- **Bar box:** a real `<textarea>` in a `<form method="get">`, `surface`, 1px `control` border that turns `ink` on focus, 20px radius. Up to 4 lines. A mirror layer behind the transparent textarea draws the rhyme marks and, in a right gutter, each line's syllable count; the mirror uses the textarea's exact font, padding, width and `white-space: pre-wrap`, so marks sit under the right letters. It reserves the tallest example's height (A7). Typed Urdu script switches that line to Nastaliq, right to left.
- **Rhyme finder demo:** the word "yaar" in a field-like chip, and the engine's results under it in three groups, "Pakki" (perfect, one or two syllables), "Kareeb" (close) and "Lambi" (perfect, three or more syllables), each result's rhyming part marked in the same colour as "yaar", its family. It mirrors the app's finder.
- **Suggestion card demo:** the app's card ([app-ui.md → Suggestion card](app-ui.md#custom-components)): "Punch up · bar 3", the original with removed words struck in `ink-faint`, the proposal with added words on `raised`, the engine's check on the captured proposal (format: "<before> → <after> syllables · rhyme B qaim"), and Accept / Edit / Reject. Accept works: the verse above updates and its marks recompute. Nothing leaves the page.
- **Delivery map demo:** the app's map for the four bars of the real take, a play button that plays the take with the playhead moving across the map, and one plain note per bar.
- **Mix demo:** the before and after waveforms (real peaks), the "Pehle / Baad" switch, play/pause, and the loudness of each in the format "Pehle <n> LUFS · Baad <n> LUFS", read from the measurements stored with the clips, never typed.
- **Nav:** wordmark; Write, Record, Mix (anchors to their sections); the sun/moon switch; "Log in" as a plain link; "Studio kholo" (secondary). Phone: wordmark, switch, 44px menu button; the menu holds the same items. Sticky: transparent with a hairline at the top, frosted `page` at 80% with a full-width `line` after scroll, constant 72px height (64px phone).
- **WhatsApp us:** a quiet secondary link in the nav (phone menu too) and the footer, labelled "WhatsApp us", opening `https://wa.me/<number>?text=Salam%20BARZ` in a new tab with `rel="noopener noreferrer"`. The number comes from `NEXT_PUBLIC_WHATSAPP_NUMBER` (digits with country code, no `+`); when it is unset or not digits, the link is not rendered anywhere, and the build still passes. It is never a primary button and carries no tracker.
- **Footer:** wordmark at 24px, "© BARZ AI", "Log in", "Credits" (the landing's own `/credits`: the demo beat's licence and the lyric engine data licences from `shared/data/NOTICE.md`, since the page ships the engine data bundle). One row on desktop, stacked on phone.

## Sections (copy waits for sign-off)

English glosses are for the reader of this spec; they never appear on the page.

| # | Section | Headline | Line | Demo | Action |
|---|---|---|---|---|---|
| 1 | Hero | Bars adhoore? Poore karo. *(Unfinished bars? Finish them.)* | Likho tum. Bolo tum. Baqi kaam studio ka. *(You write. You speak. The studio does the rest.)* | Fills the first screen. The headline's own rhyme is marked by the engine. Write / Record / Mix tabs over one panel, the bar box typing examples. | Bars save karo / Record karo / Mix karo |
| 2 | Write (`#write`) | Spelling alag. Awaaz ek. *(Different spelling. Same sound.)* | Roman Urdu ho ya English, rhyme kaan se milti hai. *(Roman Urdu or English, a rhyme is found by ear.)* | Rhyme finder for "yaar": pyaar, bazaar, intezaar next to star, guitar, bar | none |
| 3 | Co-writer | Co-writer mashwara deta hai. Faisla tumhara. *(The co-writer suggests. You decide.)* | Koi line tumhari marzi ke baghair nahi badalti. *(No line changes without your say.)* | The "Wohi Log" verse with a suggestion card on bar 3 | none (Accept works in place) |
| 4 | Record (`#record`) | Beat pe bolo. Phir dekho kahan jaldi ki. *(Say it on the beat. Then see where you rushed.)* | none | Delivery map of the real take, with play | none |
| 5 | Mix (`#mix`) | Wohi take. Ab release ke liye tayyar. *(Same take. Now ready to release.)* | none | Before / after of the real take, level-matched, with measured loudness | none |
| 6 | Close | Agla bar tumhara. *(The next bar is yours; also "next time is yours".)* | none | A second bar box, empty, placeholder "Pehla bar yahan likho" | Bars save karo |

Word count: hero 12, sections 2 to 6 between 3 and 16 each.

The verse that runs through sections 3 to 5, written for this page:

> Gira tha jab, koi na bana mera yaar
> Aaj wohi log kehte, bhai tu toh hai star
> Phone pe phone, har taraf unka shor
> Main wohi hoon, bas mic pe thoda aur zor

Expected engine result (the content test asserts it): bars 1 and 2 rhyme (**yaar / star**, family A, Roman Urdu with English), bars 3 and 4 rhyme (**shor / zor**, family B). If the engine also links "aur", it joins B as an internal rhyme.

Hero typing examples, in order: four-bar verses, each a small song in its own theme, written in original lines with the co-writer's craft rules (docs/specs/ai.md §7.2, CR-01..CR-13):

- Writing and hustle: "Qalam se kaati raatein, siyahi mein ghuli jawani / … / Ab har verse pe mera naam, har bar meri nishani" (jawani / zubani / kahani / nishani held over four bars, CR-04; the pen-and-ink image held throughout, CR-03)
- Heartbreak: "Tere jaane ke baad bhi ghar mein tera intezaar hai / … / Tu har subah ki khabar thi, ab khaali har akhbaar hai" (intezaar / kaarobaar / laachaar / akhbaar before the refrain "hai"; double meanings in the open shop with closed business and the news gone from the paper, CR-01; two cups of chai as the concrete detail, CR-02)
- Conscious: "Bijli kaatne walon ke ghar roshan, phir bhi main hater / … / Phir bhi sach bolo to log kehte hain traitor" (hater / later / creator / traitor across English; load-shedding satire that shows rather than preaches, CR-11)
- Battle: "Tum trend ke peeche bhaage, hum trend ki bunyaad / … / Tum chart pe ek hafte, hum dilon mein umar bhar yaad" (bunyaad / ijaad / aabaad / yaad; mirror lines that turn each half, CR-05, CR-12)

Copy rules for this page: read every line aloud in Waqar's voice before sign-off; any line that sounds like a translation gets rewritten in his words. Studio words (bars, beat, take, mix, record, verse) stay English.

### Phone differences

- **Hero:** headline 52px on two lines; tabs full width in one row; the panel's button full width. The Record readout lists bars one per row.
- **Write:** the finder's three groups stack.
- **Co-writer:** the suggestion card sits under the verse, full width.
- **Record:** the delivery map shows one bar per row with its note under it, the grid at full width.
- **Mix:** waveforms stack, before over after; the switch and play button sit above them.
- **Close:** the bar box is full width with the button under it.

## Motion

Six moments; nothing else moves. Content is visible by default and JavaScript adds the "before" state (M3). Each plays once, the first time its section is 30% in view (M4). Under reduced motion every final state shows at once, and the hero shows the first example fully typed with its marks (M5). GSAP through the kit's `motion.ts` helpers; only `transform`, `opacity` and `clip-path` (M6).

1. **Hero typing** (on load): examples type at 28ms per character, hold 2.4s, erase fast (M8). A rhyme mark appears the moment the engine marks the word: the underline wipes in from the left (`clip-path`, 180ms, `power2.out`) and the tint fades in (120ms). Switching tabs pauses and resumes; focusing the bar box stops the examples for good and empties it. The headline, its marks and the tabs have no entrance animation (B11).
2. **Finder answers** (30% in view): "yaar" types into the chip (28ms per character), then the three groups appear one after another (opacity and 8px rise, 160ms each, 120ms apart).
3. **Suggestion arrives** (30% in view): the proposal appears word by word (45ms per word, as the real co-writer streams), then the diff marks and the engine's check fade in (200ms). Pressing Accept (visitor's choice) updates bar 3 with a 180ms `raised` highlight.
4. **Delivery read** (30% in view): a playhead sweeps the four bars (2.8s, linear) and each syllable tick appears as it passes; early and late ticks slide 4px to their offset (120ms). Pressing play replays it in sync with the take.
5. **Before / after** (visitor's press only): swapping crossfades the two waveforms (150ms) and swaps the audio at the same position.
6. **Section headlines** (not the hero) rise 16px and fade in once (500ms) (M7).

The phone menu unfolds from under the header (`clip-path`, 380ms, `cubic-bezier(.32,.72,0,1)`) and closes in 200ms. No parallax, smooth scrolling, cursor effects or loops.

## Data

- **Rhyme marks, syllables, finder results:** `@barz/shared` engine. Static demos (headline, finder, verse, first example) are computed at build time in server components; typed input is computed in the browser by the same functions. The engine and its lexicon load after first paint (dynamic import when the bar box is first focused or the browser is idle), never in the LCP path; budget 250 KB gzipped for that chunk.
- **Delivery map:** exported from the real analysis of a real take of the verse, recorded by the owner over the demo beat; stored as `landing/src/content/demo/delivery.json` with the analyzer version.
- **Before / after audio:** before is the raw take over the beat; after is the real mix and master render. Each about 10 seconds, AAC 128 kbps, `preload="none"`. Loudness figures are measured by the real pipeline and stored with the clips; playback level-matches them.
- **Suggestion:** one real co-writer reply for "Punch up · bar 3", captured from the running app and stored in `landing/src/content/demo/suggestion.json` with the model id. Never written by hand.
- **Beat:** one beat the owner owns or holds a licence for, credited on `/credits` if its licence asks.

Sections 3 to 5 and the Mix tab need that real material. They ship when it exists; they are never mocked. Until then a preview build leaves them out.

## Accessibility and performance

- Contrast AA in both modes (values in the token table and app-ui.md).
- Tap targets 44px on phones (A2); focus ring 2px `ink`, offset 2px (A3).
- Without JavaScript (A4): all copy visible; the hero shows the first example with its marks (server-rendered, shown while the textarea is empty through `:placeholder-shown`); both bar box forms submit to sign-up with `bars`.
- Demos are `aria-hidden` behind a one-line text summary (A5), e.g. the finder: "'yaar' ki rhymes: pyaar, bazaar, intezaar, star, guitar, bar." The bar box is a real labelled input; one second after typing stops, a polite live region reads each bar's syllables and its rhymes.
- LCP is the hero headline (text): Archivo is preloaded (Latin, width axis, about 90 KB); Nastaliq is never preloaded. LCP under 2.5s on 4G, CLS under 0.05 (A6, A7).
- No sideways scroll at 360px (A8); no console errors or warnings (A9).

## Photos and credits

No photos. The only third-party asset is the demo beat:

| Asset | Source | Licence | Credit needed |
|---|---|---|---|
| Demo beat | owner to provide | owner to confirm | if the licence asks |

## Requirements

Each is proven by the journeys in §9.

- **FR-LAND-01 Real engine output.** Every rhyme mark, syllable count and finder result on the page comes from `@barz/shared/engine`. Given the hero examples, the headline and the "Wohi Log" verse, when built, then their families and counts equal the engine's output (J-LAND-13); given the visitor types two bars, then their marks appear within one frame of the keystroke on rules alone and sharpen when the data bundle arrives after first paint (J-LAND-01).
- **FR-LAND-02 Three services in the hero.** Write, Record and Mix are ARIA tabs over one panel, moved with the arrow keys; switching keeps typed bars (J-LAND-03).
- **FR-LAND-03 Listening without tricks.** Nothing autoplays; the before/after switch keeps the position and plays both sides at matched integrated loudness (J-LAND-04).
- **FR-LAND-04 Hand-off to sign-up.** Each action in the hand-off table opens its `<app>/sign-up` URL with only the listed params; `bars` holds at most 4 bars and 400 characters and the box says so when a paste is cut; the build fails without `NEXT_PUBLIC_APP_URL`; without JavaScript both bar forms still submit `bars` (J-LAND-01, J-LAND-02, J-LAND-07, J-LAND-08, J-LAND-12, J-LAND-14); the app keeps the bars and turns them into the first song (E2E-18).
- **FR-LAND-05 Fast.** Lighthouse mobile performance at least 90, accessibility, best practices and SEO at least 95, LCP under 2.5 s, CLS under 0.05; GSAP and the engine data load after first paint (NFR-PERF-10, E2E-16).
- **FR-LAND-06 Accessible in both modes.** WCAG 2.2 AA contrast in dark and light, 44 px phone targets, a visible focus ring, demos behind text summaries, no sideways scroll at 360 px; the theme follows the device with no flash and remembers the visitor's choice (J-LAND-09, J-LAND-11, E2E-16).
- **FR-LAND-07 Motion is optional.** Under `prefers-reduced-motion: reduce`, nothing animates after load and the hero shows its first example still (J-LAND-10).
- **FR-LAND-08 No tracking.** No cookies and no tracker load without consent; the page sets no storage beyond the theme choice (NFR-PRIV-07, E2E-16).
- **FR-LAND-10 WhatsApp us.** The nav and the footer link to the BARZ number through `wa.me` when `NEXT_PUBLIC_WHATSAPP_NUMBER` is set, and show no link when it is not (J-LAND-15).
- **FR-LAND-09 Credits.** The footer links the landing's `/credits`, which lists the demo beat's licence and every engine data licence from `shared/data/NOTICE.md` (E2E-16).

## 9. Verification

- **Browser journeys:** J-LAND-01 to J-LAND-12 (steps in [`.claude/skills/landing/FLOWS.md`](../../.claude/skills/landing/FLOWS.md), Playwright against the landing build), [E2E-16](../verification/journeys.md#e2e-16-landing-site) (content, call to action, axe, Lighthouse, metadata) and [E2E-18](../verification/journeys.md#e2e-18-landing-hand-off-into-the-app) (the hand-off into the app).
- **Unit checks:** J-LAND-13 (engine truth), J-LAND-14 (app URL required) and J-LAND-15 (the WhatsApp link: present with the right `wa.me` URL and `noopener` when the variable is set, absent from nav and footer when it is unset or not digits).
- **Review:** the design reviewer agent against this file, the anti-slop rules and the benchmark, before the owner sees a round.

## Open decisions

- **Copy sign-off:** Waqar reads every line aloud and signs off or rewrites (stage 3 checkpoint).
- **Real material:** one take of the "Wohi Log" verse and a beat the owner owns or licenses, for the Record and Mix demos and the Mix tab.
- **Wordmark without "AI":** recommended (see brand.md); Waqar confirms.
