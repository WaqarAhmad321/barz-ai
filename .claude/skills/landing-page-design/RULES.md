# Landing page rules

Each rule is checkable: a reviewer can look at the page and say pass or fail. Rule IDs (P1, B3...)
let review reports point at a rule. The examples come from a road-trip planner's homepage; swap in
your product's equivalent.

A project can add its own rules in its spec under "Project rules". When a client rejects something,
it becomes a rule there, with the reason.

## P. Page shape

- **P1. One question for the whole page.** The hero asks or answers one thing the visitor came
  for. E.g. "Where are you driving?". Every section answers it from another angle.
- **P2. One idea per section.** One headline and at most one short line of copy (about 20 words).
  If a section needs a second paragraph, it is two sections or one too many.
- **P3. Show, don't list.** Each section's visual is the product doing its job (a demo, a real
  result, a real record), not an illustration or a grid of features.
- **P4. One example thread.** Pick one concrete example (one trip, one customer, one project) and
  carry it through the demos so the page tells one story. E.g. Route 66, day 1, Chicago to
  Springfield.
- **P5. The hero fills the first screen.** `min-height: calc(100svh - <nav height>)`, content
  centred. The next section's headline must not peek in; it pulls focus from the main action.
- **P6. The hero works like the market leaders'.** If the product has several services, use tabs
  above one panel, and each tab holds a real input form (e.g. From, To, dates), the way booking and
  travel sites do. Tab and field labels use the client's own names for their services.
- **P7. One primary action per view.** Secondary actions are outlined or plain links.
- **P8. Low cognitive load beats completeness.** When an addition makes a section feel busy, cut
  it back to one idea. Counters, extra cards and side notes go first.
- **P9. Every action lands somewhere useful.** Buttons hand off to the product with the visitor's
  input prefilled (deep links with query params, e.g. `<app>/plan/?q=<sentence>`). Forms are real
  `<form method="get" action="...">` so they work without JavaScript.

## B. Banned

These read as templated or AI-made. Each was rejected in a real review.

| # | Banned | Why | Do instead |
|---|---|---|---|
| B1 | Decorative chips, badges, pills, tags | The most common AI-template tell; noise with no job | Pills only for real controls (tabs, buttons) |
| B2 | Tiny all-caps or monospace "eyebrow" labels above headlines | Template signature; adds a third line of reading | Let the headline stand alone |
| B3 | Decorative numbering (mile markers, "01 / 02", step counters) | Fake structure; implies a process the visitor must learn | No numbers unless they are data |
| B4 | Feature lists, bullet points, "How it works" steps in marketing copy | Explains the system instead of showing the result | One line on what the visitor gets, plus a live demo |
| B5 | System vocabulary in copy (e.g. "overnight towns", "smart engine", "AI-powered") | It is how the team talks, not how the visitor talks | Market language of using the product (W1) |
| B6 | Cartoon illustrations, AI-generated images, stock-looking photos | Visitors read them as fake instantly | Real photos of real, named things (I1) |
| B7 | Gradient buttons | Dated, template look | Flat accent fill |
| B8 | Bright accent colour with black text on it | Looks cheap, often fails contrast | White text on the accent, at least 4.5:1 |
| B9 | Magenta or purple glows, pink "AI vibe" background gradients | The default AI-startup look; also competes with an accent button | A tone tied to the product's world (e.g. a blue-hour sky behind a road) |
| B10 | Fade-up or slide-in on whole sections, cards, paragraphs or images | Reads as a template; delays content for nothing | Motion only where it shows the product working (M2) |
| B11 | Entrance animation on the hero headline | Delays the one line that matters | Static headline; motion goes in the product demo |
| B12 | Parallax, smooth-scroll libraries, cursor effects, looping glows | Distraction and jank | Nothing, or one scroll-linked detail that means something |
| B13 | One region, customer type or use case dominating the imagery of a broad product | Visitors outside it feel it is not for them | Spread the examples (e.g. coast, desert, keys, mountains for a national product) |
| B14 | Fake maps, mock dashboards with lorem data, invented numbers | Visitors spot them and stop trusting the rest | Real map tiles, real data, real numbers (I6) |

## W. Copy

- **W1. Write in the market's language.** Study how the benchmark site talks (few words, the
  language of using the product). E.g. "Tell us in one line. Get the whole road trip, planned."
  not "Our AI engine generates optimised itineraries with overnight stops."
- **W2. State what the visitor gets, never how the system works.**
- **W3. Headlines are a question or a short promise.** Under 8 words where possible. E.g.
  "Saw it in a Reel? Drive there."
- **W4. Use the client's names for their own things.** Service names, tab labels and menu items
  come from the client, not the designer.
- **W5. Buttons are verbs with an object or a clear result.** "Plan it", "Make it a trip", not
  "Submit" or "Learn more".
- **W6. Numbers are real and sourced.** Use official figures people know over computed ones. E.g.
  a road's official length from its Wikipedia article, not the routing engine's distance, which was
  up to 300 miles off.
- **W7. All copy lives in one content file** (e.g. `src/content/home.ts`), not in components, so
  it can be reviewed in one place.
- **W8. No exclamation marks, no "unlock", "seamless", "supercharge", "revolutionise".**

## C. Colour

- **C1. Tokens are named by role, never by look.** `page`, `surface`, `raised`, `line`, `ink`,
  `ink-soft`, `ink-faint`, `accent`, `motif`. Names like "chalk" or "asphalt" break the day a light
  mode arrives.
- **C2. One accent colour, for the main action only.** It fills primary buttons and nothing else:
  not progress bars, not map pins, not links. Text on it is white.
- **C3. One colour for the product's core metaphor, and only that.** E.g. amber is the road: the
  dashed line, the route on a map, a stop being planned. Nothing else uses it.
- **C4. The logo colour is separate** from the accent and the motif colour.
- **C5. Neutrals carry everything else.** Selected tabs, checkboxes and progress use `ink`.
- **C6. Contrast is AA everywhere.** Body and secondary text at least 4.5:1 (aim for 7:1 on
  `ink-soft`), large text 3:1. Check both modes.
- **C7. Ambient glows are rare and still.** At most one per section, 7 to 10% opacity, about 120px
  blur, `pointer-events: none`, never animated, dark mode only (L5). The hero may have one soft sky
  tone at about 18%.

## T. Type

- **T1. Use the client's accepted brand fonts.** Brand acceptance beats designer taste. A "cooler"
  display face was rejected by the client in the real project; the accepted pair (Plus Jakarta Sans
  for headlines and UI, Lato for body) shipped.
- **T2. At most two families.** One for headlines and UI, one for body copy if the brand has it.
- **T3. A clear scale.** E.g. hero 92/44px (desktop/phone), section headline 58/36px, body
  18/16px at 150% line height. Headlines tight: line height about 104%, tracking about -3.5%.
- **T4. Body copy in `ink-soft`**, headlines in `ink`.
- **T5. Load fonts with `next/font`** (or equivalent) with fallback metrics, so nothing shifts when
  they load.

## I. Imagery and data

- **I1. Every photo is a real, named thing** (a place, a product, a team, a customer's work). The
  alt text names it.
- **I2. Every photo has a licence.** Public sources like Wikimedia Commons work (the Wikipedia API
  gives the file and its licence). Credit them on a `/photo-credits` page linked from the footer.
  Images without a marketing licence are listed as "replace before launch".
- **I3. Source at least 3x the display size and pre-crop.** Low-res landscape sources looked soft
  when cropped into tall 9:16 cards.
- **I4. Replacing a photo means a new filename.** Image caches key on the URL.
- **I5. Photo areas are dark islands** in both colour modes (L3).
- **I6. Real data beats computed data, and real tiles beat fake maps.** Use real map tiles (e.g.
  Esri basemaps, credited) and real routes, pre-rendered as an image with SVG on top for speed.

## M. Motion

- **M1. Few moments, each with a meaning.** Around five to seven on a long page. Everything else
  stays still.
- **M2. Motion shows the product working.** Kept in the real project: example inputs typing
  themselves in the hero, a road's dashes moving with scroll, a product demo building itself, a line
  that forks toward two options, stamps landing, one neon sign flickering on once.
- **M3. Content is visible by default.** JavaScript adds the "before" state (`gsap.from`). A failed
  or blocked script never hides content.
- **M4. Each moment plays once**, the first time its section is about 30% in view.
- **M5. Reduced motion shows the final state.** Every moment runs inside
  `prefers-reduced-motion: no-preference`. Typing examples show the first one, fully typed.
- **M6. Animate only `transform`, `opacity`, and SVG strokes or `clip-path` on small elements.**
  Progress bars use `scaleX`.
- **M7. Section headlines may rise 16px and fade in once (about 500ms).** Nothing else enters.
- **M8. Typing examples:** about 28ms per character, hold about 2.4s, erase fast. Pause on tab
  switch and resume where they stopped. Stop for good when the visitor focuses the input. The box
  reserves the tallest example's height so it never jumps.
- **M9. Nothing loops** except a loading shimmer that stands in for real loading.

## L. Light and dark

- **L1. Both modes are designed.** Same layout, type and colour roles; only token values change.
- **L2. Follow the device, remember the switch.** The page follows `prefers-color-scheme`; a
  sun/moon switch overrides it and is saved in `localStorage`. A tiny script in `<head>` applies
  the saved choice before first paint, so there is no flash.
- **L3. Photo areas stay dark in both modes.** Mark them `scheme-dark` so tokens inside resolve to
  dark values and white text on photos never flips to black.
- **L4. Accent and motif lines go one shade deeper on white.** A colour that glows on dark
  disappears on white.
- **L5. No ambient glows in light mode.** On white they read as stains. A soft hero sky may stay.
- **L6. Shadows are lighter in light mode**, about a third of the dark-mode strength.
- **L7. Provide a flat logo variant for light mode.** Glowing or neon logos go muddy on white.
- **L8. A dark full-bleed ending becomes an inset "postcard" in light mode:** content width,
  rounded (e.g. 28px, 24px on phones), with space before the footer. A full-width black band reads
  as a hole in a light page, and fading it into white reads as fog.

## N. Neon and other signature effects (optional)

Neon fits products with a night, travel or signage world. The rules generalise to any signature
effect (grain, glass, holographic foil): it goes only where it would exist in the real world.

- **N1. Dark mode only.** In light mode the same elements are flat, except inside dark islands.
- **N2. Only on things that are lit in the real world.** For a road trip: signs, road lines,
  motel-style stamps, one input frame.
- **N3. Three or four tube colours, each with one job.** E.g. cyan for the closing sign and the
  input frame, pink for a deal amount (like a VACANCY sign), amber for the road, white for a stamp.
- **N4. Never on body copy, cards, buttons or photos.** At most one neon headline on the page.
- **N5. Nothing neon loops.** The only neon motion is one sign flickering on once.
- **N6. A neon colour is not the accent.** The accent fills buttons; neon is a sign's light.

## K. Layout and components

- **K1. Sticky nav: transparent at the top, frosted after scroll, constant height.** Nothing below
  it jumps. Put the frosted fill on its own layer (see GOTCHAS).
- **K2. Content width about 1200px**, side padding about 120px desktop and 20px phone, section gap
  about 140px desktop and 72px phone.
- **K3. A small radius scale.** E.g. 12px inner photos, 16px cards, 20px panels and inputs, full
  for buttons and tabs.
- **K4. Phone grids use one `minmax(0, 1fr)` column** so a scrolling row cannot stretch the page.
- **K5. Tabs follow the ARIA tabs pattern:** `role="tablist"`, `tab`, `tabpanel`, arrow keys,
  Home and End, roving `tabIndex`.
- **K6. All tab panels stay mounted** (inactive ones `hidden`), so switching tabs never loses what
  was typed, and the panel height does not jump.
- **K7. Form fields look like a booking bar:** a small `ink-soft` label over the value, one row on
  desktop, stacked on phones.
- **K8. Dropdown menus are photo-led** where the product is visual, and close on Escape, outside
  click and window blur.
- **K9. The phone menu** makes the page `inert`, locks scroll on `<html>`, returns focus to its
  button and closes when the viewport widens.

## A. Accessibility and performance floor

- **A1. Contrast AA in both modes** (C6).
- **A2. Tap targets at least 44px** on phones, including text links (add padding).
- **A3. A visible focus ring on every interactive element** (e.g. 2px `ink` outline, 2px offset).
- **A4. The page works without JavaScript:** content visible, forms submit, links work.
- **A5. Decorative visuals and demos are hidden from screen readers** (`aria-hidden`) behind a
  one-line text summary.
- **A6. LCP under 2.5s on 4G.** Preload the hero image, keep it under about 120 KB (AVIF), use
  `sizes` on every image.
- **A7. CLS under 0.05.** Reserve space for images, fonts and typed text.
- **A8. No sideways scroll at 360px.** Check with the test script.
- **A9. No console errors or warnings** on load and full scroll.

## H. Hand-off and repo

- **H1. Build the landing page in its own repo.** Never change the client's main app for
  marketing work; hand off through deep links the app already reads.
- **H2. The app URL comes from an environment variable** that the build requires. A missing value
  fails the build loudly instead of shipping dead links.
- **H3. Forms send the visitor's input as query params** the app can prefill from. Fields the app
  does not read yet are sent anyway, ready for when it does.
