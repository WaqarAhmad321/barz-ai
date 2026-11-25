# BARZ AI brand

The brand for the studio app (`client/`) and the landing site (`landing/`). Both build their tokens from this file; [app-ui.md](app-ui.md) and [landing.md](landing.md) say how each uses them.

## The idea

A home studio at night. The room is dark, and the only lights are the ones that mean something: the blue light that says the gear is ready, the red one that says you are recording, the meters, and the artist's rhymes lighting up on the page as they write. BARZ looks like that room. Nothing glows for decoration.

The artist is the voice; the studio is quiet around them. Their words are always the biggest, brightest thing on the screen.

## Name

- **BARZ** is the name in the wordmark, in the UI chrome and in conversation.
- **BARZ AI** is the full name: on first mention in running text, in page titles, metadata, emails, the footer and legal text.
- In text, BARZ is always capitals. Never "Barz", never "B.A.R.Z".

## Logo

| File | Use |
|---|---|
| [assets/barz-wordmark.svg](assets/barz-wordmark.svg) | The wordmark. Nav, sign-in panel, footer, emails. Fill is `currentColor`, so it takes `ink` in either mode. |
| [assets/barz-mark.svg](assets/barz-mark.svg) | The square mark. Favicon, app icon, avatar fallback, social card. Always on its own dark tile. |

**The wordmark** is drawn, not typeset. Each letter is built from three horizontal bands with thin slits between them, so the word itself is a stack of bars: thick horizontals, thin uprights (reverse contrast). B, A, R and Z share one grid: bands at 0–22, 39–61 and 78–100 of the cap height, uprights at 12.

**The mark** is the wordmark's B on a dark tile, with its two counters lit in `rhyme-1` gold: two bars that rhyme. It is the only place outside a rhyme mark where gold appears.

Rules:

- One colour for the wordmark: `ink` (or white on a dark island). No gradients, outlines, glows, shadows or second colours.
- The "AI" is never drawn into the logo.
- Clear space on every side: the height of one band (22% of the cap height).
- Minimum size: wordmark 20px tall; below that, use the mark. Mark 16px.
- The mark keeps its dark tile in light mode, like an app icon. Never place the bare B on a light background.
- Favicon and app-icon PNGs (16, 32, 180, 192, 512) are exported from the SVG at build time, never redrawn.

## Colour

Tokens are named by role, never by look, and every token has a light and a dark value. Exact values, contrast checks and where each one may appear are in [app-ui.md → Colour](app-ui.md#colour). The roles:

| Role | Dark (booth) | Light (daylight) | Job |
|---|---|---|---|
| `page`, `surface`, `raised`, `line`, `control` | graphite `#0E0F12` → `#1F2227` | cool white `#F4F5F7` → `#FFFFFF` | Everything structural |
| `ink`, `ink-soft`, `ink-faint` | `#EEF0F3`, `#A9AFB9`, `#868D98` | `#111317`, `#4A505A`, `#60666F` | Text and icons |
| `accent` (kashi blue) | `#4361EE` | `#2E4AE0` | The main action on a view. Nothing else. White text. |
| `rec` | `#F0525A` | `#D42F36` | Recording: the record button and the recording indicator. Nothing else. |
| `rhyme-1` … `rhyme-10` | gold `#F6BA00`, sky, coral, violet… | gold `#B08505`, sky, coral, violet… | Rhyme families in the lyrics. `rhyme-1` also lights the mark. |
| `danger`, `success`, `warning` | | | Status, always with an icon and words |
| `meter-*`, `timing-*` | | | Levels and delivery timing |

Why these:

- **Kashi blue** is the cobalt of the glazed tiles of Multan, Thatta and Lahore's old mosques, and the blue standby light on studio gear. It means "ready, go". It is the only saturated colour that is not data, so the main action is always the easiest thing to find.
- **Red is reserved for recording.** It is never the accent, never a button that doesn't record, so the artist always knows when the mic is live.
- **Rhyme colours are data.** Each colour names one rhyme family and appears only as a mark on the words. Gold comes first because it reads best on both backgrounds.
- **No glows, no gradients, no purple haze.** Light comes only from things that are on.

## Type

Two families, both free on Google Fonts and self-hosted through Fontsource.

| Family | Axes | Used for |
|---|---|---|
| **Archivo** (Omnibus-Type) | weight 100–900, width 62–125; tabular figures (`tnum`) | Everything in Latin script: headlines, UI, lyrics, numbers |
| **Noto Nastaliq Urdu** (Google) | weight 400–700 | Bars written in Urdu script, right to left |

- Headlines use Archivo narrow (width 72–85) and heavy (750–850), set tight: the condensed weight of a mixtape cover, not a startup's sans.
- UI and lyrics use Archivo at normal width (100), weight 400–600.
- Numbers (BPM, time, syllables, loudness) use tabular figures at width 85, so they don't jitter while they change.
- Nastaliq is never letter-spaced, never synthesised bold, and needs a line height of at least 2.2; it loads only when Urdu-script characters are on the page (`unicode-range`).
- Packages: `@fontsource-variable/archivo/wdth.css` (both axes) and `@fontsource-variable/noto-nastaliq-urdu`. The landing site loads the same files through `next/font/local` for fallback metrics.

Scales for each surface are in [app-ui.md → Type](app-ui.md#type) and [landing.md → Type](landing.md#type).

## Voice

**Who we talk to:** an independent rapper in Pakistan who writes in Roman Urdu mixed with English (and some Punjabi), mostly on a phone, often at night, without a studio or a producer.

**How we sound:** a friend who has been in the booth longer than you. Short, direct, warm, never hype. We talk about the work (bars, takes, the beat), never about our technology.

| Surface | Language | Example |
|---|---|---|
| Landing site | Roman Urdu with the English studio words rappers already use | "Bars adhoore? Poore karo." |
| App UI (buttons, labels, errors) | Plain English, sentence case | "Save version", "Couldn't save: you're offline. Your changes stay here and save when you're back." |
| Co-writer replies | The artist's own mix of Roman Urdu, English and Punjabi | Follows what the artist writes |

Rules:

- Write from the artist's side: what they get and do, never how the system works. "Rhymes light up as you write", not "our phonetic engine scores rhyme candidates".
- Never: "AI-powered", "generate", "unlock", "seamless", "supercharge", "revolutionise", "magic", exclamation marks.
- Studio words stay in English: bar, verse, hook, beat, take, mix, master, flow, BPM. Don't translate them into Urdu.
- Suggestions are offered, never imposed: "Try this", not "Better version". The artist decides.
- Feedback is guidance, not a verdict: "Bar 3 lands a little early", not "Bar 3 is bad".
- Errors say what happened and what to do next. They don't apologise and they're never vague.
- No imitation: we never describe a feature as "sound like <artist>".
- Numbers are real. No user counts, ratings or testimonials until they exist.
