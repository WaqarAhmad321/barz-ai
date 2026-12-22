# Studio app UI

The design system and screen designs for the studio app (`client/`). The brand behind it is [brand.md](brand.md); behaviour, API calls and acceptance criteria live in each module's spec in `docs/specs/`. When this file and a spec disagree on behaviour, the spec wins; on looks, this file wins. When the code and this file disagree, fix this file in the same change.

## Principles: an instrument, not a form

1. **The artist's words are the brightest thing on screen.** Lyrics sit on the plainest surface at the largest text size. Chrome is quiet graphite; colour is only data (rhyme marks, meters, timing) or the one main action.
2. **Everything answers at the speed of a key press.** Rhymes light up as you type, syllable counts change with every word, meters move with the voice, the playhead follows the beat. Nothing waits for a "Submit".
3. **The transport is always there.** Play, stop, loop and record live in one bar at the bottom of the studio on every tab, like the transport on a real desk. The beat can play while you write.
4. **Hands stay on the keys.** Every action in the studio has a shortcut, and the editor never needs the mouse.
5. **No forms in the flow.** Inside the studio, things are edited where they are shown: a title is renamed in place, a knob is turned, a bar is typed. Dialogs are only for things that are hard to undo.
6. **Show the work, not the machine.** Jobs show what they are doing in the artist's words ("Lining up your take with the beat"), never queue IDs or model names.
7. **Nothing is lost.** Autosave is visible, originals are never overwritten, and every suggestion waits for an explicit accept.

## Theming

- Two designed themes, **booth** (dark) and **daylight** (light). Same layout, type and roles; only token values change.
- The app follows the device setting (`prefers-color-scheme`). Settings → Appearance offers System, Light, Dark; the choice is saved and applied by a script in `index.html` before first paint, so there is no flash.
- Tokens are CSS variables on `:root` (light) and `[data-theme="dark"]` plus the media query (dark), mapped into Tailwind v4 with `@theme inline`. Components use token names only; no raw hex in components.
- **Meter wells stay dark in both themes.** Meters are lit segments in a dark bezel, like hardware; the `well` token is the same in both themes.

### Mapping to shadcn/ui

shadcn's own variable names collide with ours. Its `--accent` means "subtle hover background", not the brand accent. In `client/` the mapping is:

| shadcn variable | Our token | Note |
|---|---|---|
| `--background` | `page` | |
| `--foreground` | `ink` | |
| `--card`, `--popover` | `surface` | |
| `--primary` / `--primary-foreground` | `accent` / white | The brand accent. In client code it is `bg-primary`; never call it "accent" there. |
| `--secondary`, `--muted`, `--accent` | `raised` | shadcn's "accent" is only a hover surface |
| `--muted-foreground` | `ink-soft` | |
| `--destructive` | `danger` | |
| `--border` | `line` | |
| `--input` | `control` | Input borders need 3:1, which `line` doesn't reach |
| `--ring` | `ink` | Focus ring |

## Colour

### Neutrals, action and status

Contrast is WCAG 2.2, measured on `page` / `surface` / `raised`. Text needs 4.5:1; borders, icons and other non-text marks need 3:1.

| Token | Light | Dark | Use | Contrast light | Contrast dark |
|---|---|---|---|---|---|
| `page` | `#F4F5F7` | `#0E0F12` | App background, the lyric sheet | | |
| `surface` | `#FFFFFF` | `#16181C` | Panels, cards, inputs, popovers | | |
| `raised` | `#ECEEF1` | `#1F2227` | Cards inside panels, hover rows, selected rows, chat bubbles from the artist | | |
| `line` | `#DADDE2` | `#2C3037` | Dividers and card borders (decorative, not a control boundary) | | |
| `control` | `#7A808B` | `#6E7581` | Input, checkbox, slider and knob borders and tracks | 3.6 / 4.0 / 3.4 | 4.1 / 3.8 / 3.4 |
| `ink` | `#111317` | `#EEF0F3` | Primary text, icons, selected tab, playhead, focus ring | 17.1 / 18.6 / 16.0 | 16.8 / 15.6 / 14.0 |
| `ink-soft` | `#4A505A` | `#A9AFB9` | Secondary text, labels, meta | 7.4 / 8.1 / 7.0 | 8.7 / 8.1 / 7.2 |
| `ink-faint` | `#60666F` | `#868D98` | Placeholders, disabled text, bar numbers, removed words in a diff | 5.3 / 5.8 / 5.0 | 5.7 / 5.3 / 4.8 |
| `accent` | `#2E4AE0` | `#4361EE` | The main action of a view, white text | white on it 6.6 | white on it 5.0 |
| `accent-hover` | `#2840C7` | `#3A56DB` | Hover | white 7.9 | white 5.9 |
| `accent-press` | `#2236AA` | `#3249C2` | Pressed | white 9.7 | white 7.3 |
| `rec` | `#D42F36` | `#F0525A` | Record button, recording indicator, recording lane edge | 4.5 / 4.9 / 4.2 | 5.5 / 5.1 / 4.6 |
| `danger` | `#C42B2B` | `#FF7A72` | Errors, destructive actions (text, icon, outline) | 5.2 / 5.6 / 4.9 | 7.6 / 7.0 / 6.3 |
| `success` | `#17703F` | `#3DD68C` | Saved, done | 5.6 / 6.1 / 5.3 | 10.2 / 9.5 / 8.5 |
| `warning` | `#8F5400` | `#F5B83D` | Needs attention (budget nearly used, clipping risk) | 5.6 / 6.1 / 5.3 | 10.8 / 10.0 / 9.0 |
| `selection` | `#CFD5DE` | `#39404A` | Text selection, selected waveform region | ink on it 12.6 | ink on it 9.2 |
| `well` | `#0B0C0F` | `#0B0C0F` | Meter and level wells, both themes | | |

Rules:

- **Accent is the main action of the view and nothing else**: "New song", "Save version", "Render mix", "Upload beat", "Create account". One per view. Never a link, a selected tab, a progress bar, a toggle, a chart or an icon colour.
- **`rec` only means recording.** The record button (always a filled circle), the elapsed-time dot while recording and the left edge of the lane being recorded. Never on text, never on a button that doesn't record. White text on it is not allowed (3.5:1 in dark).
- **Status colours always come with an icon and words.** Never colour alone.
- **Disabled:** `raised` fill, `ink-faint` text, no accent.
- **Selected tabs, checkboxes, switches, progress** use `ink` (C5 in the kit's rules).
- **Shadows and glows:** see Elevation; no glows anywhere.

### Rhyme families

The editor colours each rhyme family. Ten slots, each vowel sound with its home slot (below); the values were stepped per theme and checked with the Machado 2009 colour-blindness simulation (OKLab ΔE×100, the dataviz validator).

| Slot | Name | Light | Dark |
|---|---|---|---|
| `rhyme-1` | gold | `#B08505` | `#F6BA00` |
| `rhyme-2` | sky | `#088CB9` | `#3EC7FE` |
| `rhyme-3` | coral | `#9B1207` | `#D95544` |
| `rhyme-4` | violet | `#692E9B` | `#9E66D7` |
| `rhyme-5` | pink | `#C84C8B` | `#FF8CC1` |
| `rhyme-6` | green | `#047E39` | `#37BB62` |
| `rhyme-7` | orchid | `#9C3B96` | `#D773D0` |
| `rhyme-8` | orange | `#9C5301` | `#E87F07` |
| `rhyme-9` | cyan | `#089797` | `#14DFE0` |
| `rhyme-10` | lime | `#628202` | `#93BC2D` |

What the check found:

- **Slots 1 to 5, any two together:** colour-blind separation ≥ 8 (target) and normal-vision ≥ 15 in both themes. Light worst pair 9.1 / 19.5; dark worst 10.7 / 19.1.
- **Slot 6:** the worst pair falls to 7.2 to 7.3 (green against coral under deuteranopia), legal only with the secondary encoding below.
- **Slots 7 to 10:** some pairs fall below the floors (pink against orchid is 10.2 even for normal vision). They are told apart by their letters.
- **Each slot against the next:** colour-blind ≥ 11.2, normal ≥ 15.2 in both themes.
- **Contrast:** every mark is ≥ 3:1 on `page` and `surface` in both themes. In light mode gold is 2.9:1 on `raised`, so rhyme marks are never drawn on `raised`.
- **Dark lightness is deliberate:** the dark values sit at OKLCH L 0.62 to 0.82, above the validator's chart band (0.48 to 0.67), because a mark is a thin underline under text, not a filled area, and has to read as lit.

How marks look:

- The rhyming part of the word (not the whole word, and it starts at the vowel: "khw**aab**", "y**aar**") gets a 3px underline in the family colour, 4px below the baseline, plus a tint behind it: 16% of the colour over `surface` in light, 22% in dark. The text stays `ink` (ink on every tint measures ≥ 9.4:1).
- Every family also has a letter (A, B, C…) in the order the families first appear in the song. The scheme column at the end of each bar shows its end word's family letter on that family's tint chip, so the chip and the marks always agree, and hovering or focusing any mark shows "Rhyme B · 4 bars". An end that rhymes with nothing gets a letter after the families' and no tint.
- When more than five families are visible in one section, every mark shows its letter as a small superscript. Settings → Appearance → "Always show rhyme letters" turns this on everywhere.
- Internal rhymes use the same colour with a dotted underline; end rhymes are solid. Multisyllabic rhymes underline the whole span.

Assignment (the lyric engine's `slot` on each family, rendered by `client/src/features/lyric-tools/`):

- A family's colour comes from its vowel sound, so the same rhyme sound has the same colour in every song: `-aa` words (`yaar`, `star`, `raat`) take `rhyme-1` gold, `-o` (`shor`, `flow`) `rhyme-2` sky, `-ee` (`jeet`, `zindagi`) `rhyme-3` coral, `-e` (`game`, `seene`) `rhyme-4` violet, `-oo` (`khoon`, `you`) `rhyme-5` pink, `-ay` (`high`, `fly`) `rhyme-6` green, `-ow` (`now`, `how`) `rhyme-7` orchid, `-oy` (`boy`, `toy`) `rhyme-8` orange. The vowel is the last one of the rhyme, so `kudi` and `zindagi` are `-ee`. When that slot is held by another family with the same vowel, the new family takes the nearest free slot (`rhyme-9` and `rhyme-10` are only reached this way).
- A family keeps its slot while it exists. Editing never repaints families that still exist.
- An eleventh simultaneous family gets a neutral `ink-faint` dotted underline plus its letter.
- Colour follows the family across the whole song, not per section.
- Rhyme colours appear only on rhyme marks, scheme chips and the rhyme finder. Never on buttons, charts, status or decoration.

### Meters, timing and roles

| Token | Value (both themes, inside `well`) | Use |
|---|---|---|
| `meter-ok` | `#3DD68C` | Level below −12 dBFS |
| `meter-hot` | `#F5B83D` | −12 to −3 dBFS |
| `meter-clip` | `#FF5A5F` | Above −3 dBFS, and the latched clip light |
| `meter-off` | `#23262C` | Unlit segments |

| Token | Light | Dark | Use |
|---|---|---|---|
| `timing-early` | `#1F6FC4` | `#6CB6FF` | A syllable that lands before the beat (rushed) |
| `timing-late` | `#B4530A` | `#FF9F5A` | A syllable that lands after the beat (late) |
| on the beat | `ink-faint` | `ink-faint` | Neutral midpoint |

Timing is diverging: blue and orange stay apart for colour-blind readers, and the offset is also drawn as position (a tick left or right of its grid line), so colour is never the only cue.

Take roles (main, double, ad-lib) are not coloured. They are told apart by their lane label and an icon, so colour stays free for rhymes.

### Effect families

The mixer's effect cards carry a family accent: a 4px top edge, the family icon and the curve stroke. The family is also named in words on the card, so colour is never the only cue. Contrast is ≥ 4.5:1 on `surface` and ≥ 4.2:1 on `raised` in both themes.

| Token | Light | Dark | Family |
|---|---|---|---|
| `fx-repair` | `#8A6A00` | `#E2B93B` | Clean-up: hum removal, noise reduction, plosive control, breath reduction |
| `fx-eq` | `#0A7C86` | `#3CCAD6` | Tone shaping: high-pass, parametric EQ, tone and air, master tone |
| `fx-dynamics` | `#7A3FC8` | `#B08CFA` | Level: input, gate, compressors, de-esser, limiters, ducking |
| `fx-character` | `#B0480F` | `#FF8F52` | Colour: low-pass and lo-fi, saturation |
| `fx-space` | `#2F6FB8` | `#6FB3F7` | Space: doubler, reverb, delay, stereo |

Family colours appear only on effect cards and their curves.

## Type

Families and loading are in [brand.md → Type](brand.md#type). Archivo's width axis is set with `font-stretch` (e.g. `font-stretch: 85%`).

| Role | Family, width, weight | Desktop | Phone | Line height | Use |
|---|---|---|---|---|---|
| Display | Archivo 75%, 800, tracking −1.5% | 40px | 30px | 1.05 | Page titles: "Songs", "Beats" |
| Title | Archivo 85%, 700 | 22px | 20px | 1.25 | Song title in the studio, dialog titles |
| Heading | Archivo 100%, 600 | 16px | 16px | 1.35 | Panel and card headings |
| Body | Archivo 100%, 400 | 15px | 16px | 1.5 | Paragraphs, chat, feedback notes |
| UI | Archivo 100%, 500 | 14px | 15px | 1.4 | Buttons, inputs, menus, tabs |
| Label | Archivo 100%, 500, `ink-soft` | 12px | 13px | 1.35 | Field labels, channel-strip names, meta |
| Lyric | Archivo 100%, 500 | 20px | 18px | 1.6 | Bars in the editor and teleprompter |
| Lyric, Urdu script | Noto Nastaliq Urdu 400 | 22px | 20px | 2.3 | Bars typed in Urdu script |
| Data | Archivo 85%, 500, `tnum` | 13px | 13px | 1.3 | BPM, time, syllables, dB, LUFS, bar numbers |

- Phone sizes for inputs never go below 16px, so iOS does not zoom on focus.
- Sentence case everywhere. No all-caps labels except the "REC" text next to the recording dot.
- Each bar sets `dir="auto"` and `unicode-bidi: plaintext`, so a bar typed in Urdu script runs right to left and a Roman Urdu bar runs left to right, each by its own first letter. Gutters (bar number, syllables, scheme letter) stay in place.
- Nastaliq rows are taller (line height 2.3) so the script's descending joins never clip. Never letter-space Nastaliq; it breaks the joins.

## Space and layout

- **Spacing scale (px):** 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80. Components use 4 to 24; page layout uses 24 to 80.
- **Breakpoints:** phone below 640, tablet 640 to 1023, desktop 1024 and up, wide 1440 and up.
- **App frame:** top bar 56px (phone 52px). Page content max width 1200px with 32px side padding (phone 16px). The studio is full width.
- **Studio frame (desktop):** left rail 232px, right panel 360px (resizable 320 to 480, collapsible), transport 64px at the bottom. The lyric sheet is centred with a max line length of 760px.
- **Tap targets** at least 44×44px on touch; dense desktop controls may be 32px tall with a 44px hit area.
- **Phone grids** use `minmax(0, 1fr)` columns so a long bar or a scrolling row never widens the page.

## Radii

| Token | Value | Use |
|---|---|---|
| `radius-xs` | 4px | Rhyme tints, scheme chips, meter segments, clip corners |
| `radius-sm` | 8px | Buttons, inputs, menu items, tags |
| `radius-md` | 12px | Cards, panels, suggestion cards, chat bubbles |
| `radius-lg` | 16px | Dialogs, sheets, the auth panel |
| `radius-full` | 999px | Transport buttons, avatar, switches, segmented controls |

## Elevation

Depth comes from the surface steps (`page` → `surface` → `raised`), not from shadows. Shadows are only for things that float above the page.

| Level | Dark | Light (about a third) | Use |
|---|---|---|---|
| Float | `0 12px 32px -8px rgb(0 0 0 / .55)` | `0 8px 20px -8px rgb(17 19 23 / .16)` | Popovers, menus, tooltips, toasts |
| Overlay | `0 24px 64px -12px rgb(0 0 0 / .65)` | `0 16px 40px -12px rgb(17 19 23 / .20)` | Dialogs, sheets |

Overlays dim the page with `page` at 70% (dark) or `ink` at 30% (light). No glows, no inner shadows, no blur on content.

## Motion

| Kind | Duration | Easing |
|---|---|---|
| Micro (hover, press, toggle) | 120ms | `cubic-bezier(.2, 0, 0, 1)` |
| State (tab, rhyme mark appearing, row selection) | 180ms | same |
| Enter (panel, popover, sheet, dialog) | 240ms | same |
| Exit | 70% of its enter | `cubic-bezier(.4, 0, 1, 1)` |

- Animate only `transform` and `opacity` (and SVG strokes for knob arcs).
- Motion shows state: a mark fades in as a rhyme forms, a suggestion slides in beside the bar it changes, the playhead moves.
- **Live data is not decoration.** Meters, the playhead, waveform progress and streaming text keep updating under reduced motion, because they carry information. Their easing and peak falloff become instant.
- Under `prefers-reduced-motion: reduce`, every transition above becomes an instant change.
- Nothing loops except a loading shimmer that stands in for real loading, and the recording dot, which blinks once a second only while recording (a steady dot under reduced motion).

## Icons

- **Lucide** (the shadcn default), stroke 1.75, sizes 16 (inline), 20 (buttons, menus) and 24 (transport, empty states). Colour `ink` or `ink-soft`; never a rhyme colour.
- Transport uses filled glyphs at 24px: play, pause, stop (square), record (filled circle in `rec`), loop, metronome, count-in.
- Icon-only buttons always have an `aria-label` and a tooltip with the shortcut ("Play · Space").
- No emoji in the UI.

## Components

### From shadcn/ui

Button (variants: primary, secondary, ghost, destructive, icon), Input, Textarea, Label, Form (react-hook-form), Select, Combobox (Command + Popover), Checkbox, RadioGroup, Switch, Slider, Tabs, ToggleGroup, Dialog, AlertDialog, Sheet, Popover, Tooltip, DropdownMenu, ContextMenu, Toast (Sonner), Skeleton, ScrollArea, Separator, Avatar, Badge (only for real status: song status, analysis status).

Button looks:

- **Primary:** `accent` fill, white text, 600 weight. One per view.
- **Secondary:** `surface` fill, 1px `control` border, `ink` text.
- **Ghost:** no fill, `ink-soft` text, `raised` on hover.
- **Destructive:** `danger` text and 1px `danger` border on `surface`; filled `danger` only inside a confirming AlertDialog.
- Heights 36px (desktop default), 32px (dense), 44px (phone and onboarding). Focus ring 2px `ink`, offset 2px.

### Custom components

Each lives in the feature that owns it; shared primitives (knob, meter, waveform, A/B toggle, job progress) live in `client/src/shared/ui/`.

**Lyric bar row** (`features/studio`, marks from `features/lyric-tools`)

```
 ┌────┬──────────────────────────────────────────────────────────┬─────┬────┐
 │  3 │ Phone pe phone, har taraf unka sh̲o̲r̲                      │   9 │ ▪B │
 └────┴──────────────────────────────────────────────────────────┴─────┴────┘
  bar no.  text (Lyric type) with rhyme marks                     syll.  scheme
```

- Gutter left: bar number, Data type, `ink-faint`. Right: syllable count (Data, `ink-soft`) and the end-rhyme letter on its family tint.
- A thin weight line under the syllable count shows the bar's length against the section's median; a bar the engine flags as dense turns its count `warning` with a "Dense" tooltip that says why ("17 syllables, section average 12").
- States: idle; focused (caret, row on `raised` at 50%); selected (`selection`); has a pending suggestion (2px `ink` left edge and a "1 suggestion" link); empty (placeholder "Write a bar"); Urdu script (RTL, taller row).
- Marks are painted with the CSS Custom Highlight API (`CSS.highlights`, one highlight per family, styled with `::highlight(rhyme-1)`), so the text node is never split into spans and the caret and input method are never disturbed. Where the API is missing, a mirrored overlay layer behind a transparent text layer draws the same marks.
- Keys: Enter new bar; Backspace at start joins with the previous bar; Alt+↑/↓ move the bar; Ctrl/Cmd+K rhyme finder for the word at the caret; Ctrl/Cmd+J ask the co-writer about the selection.

**Section header**

```
 Verse 1 · 8 bars                                          ⋯
```

- Title type, editable in place. Bar count in Label type. Drag handle on hover; the menu holds rename, change type (intro, hook, verse, pre-hook, chorus, bridge, outro), move, duplicate, delete (with undo toast).
- A section can collapse to its header.

**Waveform** (`shared/audio/peaks-waveform.tsx`: canvas, drawn from the server's peaks file, cursor on the shared transport's clock)

- Drawn as bars (bar width 2, gap 1, radius 1): the brand's bars, and readable at small heights.
- Unplayed `ink-faint`, played `ink`, cursor 2px `ink`, selected region `selection`.
- Heights: 40px (thumbnail), 64px (timeline lane), 120px (take detail).
- States: loading (shimmer at the final height), ready, error ("Couldn't load audio. Retry"), processing (shimmer plus the job label).
- Click or drag to seek; the waveform is a `role="slider"` with arrow keys moving one beat (or 1s without a BPM). Where it takes a selection (a loop region), dragging selects, Shift with an arrow, Page or Home/End key extends the selection from the playhead (the edge farther from the playhead moves), and Esc clears it; the slider's value text names the selected range.

**Timeline**

```
  bar 1         2         3         4         5         6
 ─┼────┬────┬───┼────┬────┬───┼────┬────┬───┼────┬────┬──  ruler (bars.beats, or mm:ss)
 Beat     ▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁      lane
 Main  ⏺    ▕▁▃▆▇▆▃▁▂▅▇▅▂▁▃▆▇▆▃▁▏                            take 3
 Double     ▕▁▂▅▆▅▂▁▁▄▆▄▁▏                                    take 1
 Ad-lib                    ▕▃▆▃▏                              take 2
              │ playhead (ink, 2px)       ░░░ loop region (selection)
```

- Lanes: Beat, Main, Double, Ad-lib. Lane header 120px wide: name, role icon, mute, solo, take picker.
- Clips are takes on `raised` with a `radius-xs` corner and the take name; the lane being recorded has a 3px `rec` left edge.
- Zoom with Ctrl/Cmd + scroll or pinch; snap to beat when a BPM is known; drag a clip to nudge it (Alt drag: no snap).
- Phone: lanes stack at 48px with the header collapsed to an icon; horizontal scroll inside the timeline only.

**Transport**

```
 ┌────────────────────────────────────────────────────────────────────────────────────────┐
 │ ⏮  ▶  ■  ⟲   │ 002.3.1   00:12.4 / 03:20 │ 92 BPM  ♩ count-in  🕪 click │ ⏺ REC │ in ▮▮▮▯ │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

- Fixed at the bottom of the studio on every tab, 64px, `surface` with a top `line`.
- Buttons are round 40px (record 48px). Time shows bars.beats.ticks and mm:ss.t (click to swap the primary one), Data type.
- BPM is the song's confirmed beat BPM; clicking it opens the beat's BPM confirm (tap tempo).
- The record button appears only on the Record tab; elsewhere the slot shows the beat name.
- Input meter (Record tab) is a horizontal meter in a `well`.
- Keys: Space play/pause (when focus is not in a text field), Enter stop and return, L loop, M metronome, C count-in, R record (Record tab).
- Phone: a 56px mini transport (play, time, record on the Record tab); tap it to expand the full transport as a sheet.

**Knob**

- 40px (32px dense). A 270° arc track in `control`, the value arc and pointer in `ink`, the value under it in Data type with units ("−3.0 dB", "40%").
- Drag up or right to increase, Shift for fine steps, double-click to reset to the default, scroll to nudge.
- `role="slider"` with `aria-valuetext` including units; arrows ±1 step, Page Up/Down ±10, Home/End min/max.

**Meter**

- Vertical (channel strips) or horizontal (input), segments in a `well`: `meter-ok`, `meter-hot`, `meter-clip`, unlit `meter-off`.
- Peak-hold line for 1s; the clip light latches until clicked.
- The master meter adds short-term and integrated loudness (LUFS) and true peak, Data type.
- Hidden from screen readers except the clip state, which is announced once ("Main vocal clipped").

**Channel strip**

```
 ┌──────────┐
 │ Main     │  name + role icon
 │ ▪ Clean  │  chain slots: on/off, click to open settings
 │ ▪ EQ     │
 │ ▪ Comp   │
 │ ▫ Reverb │  (bypassed)
 │  ◜Gain◝  │  knob
 │  ◜Pan ◝  │  knob
 │ ┃    ▮   │  fader + meter
 │ ┃    ▮   │
 │ −3.0 dB  │
 │ [M] [S]  │  mute, solo
 └──────────┘
```

- 96px wide (desktop), on `surface`, `radius-md`. Master strip is wider (128px) with loudness readouts.
- Fader: vertical slider 160px, 0 dB detent, scale at 0, −6, −12, −24, −∞; `role="slider"`.
- Mute and solo are toggles (pressed = `ink` fill, `page` text).

**Delivery map** (`features/analysis`)

```
 Bar 3  │ 1 · · · │ 2 · · · │ 3 · · · │ 4 · · · │   "Second half rushed, about 80 ms early."
        │ ┃ ┃ ┃ ┃ │ ┃ ┃ ┃ ┃ │ ┃┃ ┃┃┃  │ ┃┃┃  ◦  │
          on beat               early ◀    breath ◦
```

- One row per bar on a 16-step grid (four beats). Each syllable is a tick placed at the time it was sung; on-beat ticks `ink-faint`, early ticks `timing-early` and drawn left of their grid line, late ticks `timing-late` and right of it.
- Breaths are hollow circles; unclear words get a dotted `ink-faint` underline in the lyric text above.
- The plain-language note for the bar sits to its right (phone: below it). Clicking a row plays that bar.
- A text table view (bar, average offset in ms, note) is one toggle away and is what screen readers get.
- The note never contradicts the class: a bar classed by its drift says where it ends ("Starts early and ends late."), not its average.
- States: analysing (job progress), ready, nothing to show (a finished, failed or missing run says so and offers to analyse again), "Couldn't line up the lyrics" (when alignment confidence is low the map shows timing only, with a note), no beat (timing against the beat is hidden; pauses and clarity still show).

**A/B toggle**

- A two-segment control: "Before" / "After", 36px, `radius-full`. Selected segment `ink` fill with `page` text.
- Swapping keeps the playhead position and swaps within 20ms. Key B swaps.
- "Match loudness" (on by default) plays both at the same integrated loudness, so the artist judges the sound, not the volume. The offset applied shows in Data type ("After −4.2 dB for matching").

**Job progress**

- A step list in the artist's words with the current step's status: "Uploading · Checking the file · Finding the tempo · Lining up with the beat · Done".
- Indeterminate shimmer when the job gives no percentage; a `scaleX` bar when it does. Never an invented percentage.
- Failed: the step turns `danger` with the error's `detail` and a "Try again" button. Elapsed time after 10s.
- Polls `/jobs/{job_id}`; the component announces done or failed once through a polite live region.

**Streaming chat bubble** (`features/cowriter`)

- Artist messages right-aligned on `raised`; co-writer messages left-aligned on `surface` with a 1px `line` border, max width 92% of the panel.
- While streaming: text appends as it arrives with a block caret at the end; a "Stop" button replaces "Send".
- Screen readers get the message once it completes (the live region updates on the stream's end event, not per token).
- Bars inside a reply render as lyric lines with rhyme marks and an "Insert" action, which creates a suggestion; nothing goes into the draft directly.
- Interrupted stream: the partial text stays, with "Stopped: connection lost. Retry".

**Suggestion card with diff** (`features/cowriter`)

```
 ┌───────────────────────────────────────────────────────────┐
 │ Punch up · bar 3                                          │
 │ Phone pe phone, ̶h̶a̶r̶ ̶t̶a̶r̶a̶f̶ unka shor                     │  original: removed words struck, ink-faint
 │ Phone pe phone, missed calls ka shor                      │  proposal: added words on raised, ink underline
 │ 9 → 10 syllables · keeps rhyme B                          │  engine check
 │ [Accept]  [Edit]  [Reject]                                │
 └───────────────────────────────────────────────────────────┘
```

- Word-level diff. Removed words are struck through in `ink-faint`; added words are `ink` on `raised` with a 2px `ink` underline. No red or green: those are status colours.
- The engine's check shows under the proposal: syllable change and whether the rhyme is kept.
- Accept is an `ink`-filled button (several cards can be on screen, so none of them uses the accent); Edit opens the proposal inline; Reject is ghost. Keys when the card is focused: A, E, R.
- After accept: the bar updates with a 180ms highlight and an undo toast. After reject: the card collapses into history.
- Phone: cards stack full width in the co-writer sheet; the bar it targets scrolls into view above.

**Other custom pieces**

- **Rhyme finder:** a popover (sheet on phone) for the word at the caret, grouped "Perfect", "Close", "Multi-syllable", each word with its family colour if it already rhymes in the song. Click inserts nothing; it copies or offers "Replace word" as a suggestion.
- **Flow panel:** per section, a list of bars with syllable counts as horizontal bars (`ink-soft`), the scheme as letters, and plain notes from the engine ("Bars 5 and 6 are 4 syllables longer than the rest").
- **Count-in overlay:** big beat numbers 1 to 4 in Display type over the timeline, synced to the click.
- **Latency calibration:** a one-screen check that plays clicks, listens, and shows the measured latency in ms with "Use this".
- **Uploader:** a drop zone on `surface` with a dashed `control` border; per-file rows with name, size, progress, then the job progress.
- **Empty state:** an icon, one line saying what to do, and one button. No illustrations.
- **Error state:** what happened (the problem's `detail`), and the action that fixes it.

## Screens

Every data view handles loading (skeletons at final size), empty, error and success. Desktop wireframes are drawn at 1440; phone at 390.

### App shell

```
desktop (≥ 1024px)                         tablet (768 to 1023px) and inside a song
┌────────────┬─────────────────────────┐   ┌────┬──────────────────────────────┐
│ BARZ       │                         │   │ ▪B │                              │
│[+ New song]│  page content (max 1200)│   │ [+]│  page content, or the studio │
│ ⌂ Studio   │                         │   │ ⌂  │  frame with its own bar      │
│ ∿ Beats    │                         │   │ ∿  │                              │
│            │                         │   │    │                              │
│ ◯ Raat Ka… │                         │   │ ⇥  │  ⇥ expand/collapse toggle    │
└────────────┴─────────────────────────┘   │ ◯  │                              │
  232px rail, expanded                      └────┴──────────────────────────────┘
                                              64px rail, compact

phone (< 768px)
┌──────────────────────────┐
│ BARZ                   ◯ │ 52px top bar
├──────────────────────────┤
│        content           │
├──────────────────────────┤
│ Studio Beats  (+)  Profile│ 56px bottom nav (outside a song)
└──────────────────────────┘
```

- Wide screens have a left rail (`app/shell/nav-rail.tsx`, landmark "Main"): the wordmark (home), New song (outlined button), Studio and Beats, and at the bottom the avatar menu. On desktop outside a song it is expanded (232px) and shows labels; on tablets and inside a song it is compact (64px, icons with tooltips) and widens over the content on hover or keyboard focus, and a toggle above the avatar pins it open or closed.
- The current page is marked with `aria-current="page"` and a 3px `ink` bar at the rail's left edge.
- Phones have a 52px top bar (wordmark, avatar menu) and a 56px bottom nav: Studio, Beats, New song in the centre, Profile. Inside a song the studio's own bar and bottom tabs replace both; the bottom bars pad for the home indicator below their fixed height (`env(safe-area-inset-bottom)`).
- The avatar menu holds Profile, Settings, Theme (System, Light, Dark), Credits (`/credits`), Sign out. Its trigger is named "<artist name>, account menu": the name is visible in the expanded rail, and the initials are decorative.
- New song in the rail or bottom nav goes to the studio home and opens the New song dialog there.

### Sign in, sign up, verify, password reset

```
desktop
┌────────────────────────────────┬─────────────────────────────────────────────┐
│ dark island (scheme-dark)      │                                             │
│                                │   Create your account                       │
│  BARZ                          │                                             │
│                                │   Email     [                         ]     │
│  Gira tha jab, koi na bana     │   Password  [                      👁 ]     │
│  mera ya̲a̲r̲                     │             <password rule from auth spec>  │
│  Aaj wohi log kehte, bhai tu   │                                             │
│  toh hai sta̲r̲                  │   [Create account]                          │
│                                │   Already have one? Log in                  │
└────────────────────────────────┴─────────────────────────────────────────────┘
  40% width                          60% width, form max 400px, vertically centred

phone: the dark panel shrinks to a 120px band with the wordmark; the form follows.
```

- The left panel is a dark island in both themes. Its couplet is marked live by the lyric engine in the browser (real output, not a picture).
- Sign up: email, password (show/hide, rule shown under the field), "Create account". Sign in: email, password, "Log in", "Forgot password?".
- **Arriving from the landing site** with `service`, `bars` and `bpm` (auth, landing hand-off): the sign-up page keeps the valid values, removes them from the address, and the left panel shows the visitor's own bars, rhyme-marked, under "Your bars are waiting." After onboarding they become the first song's draft and the studio opens on the tab `service` names.
- **Verify:** "Check your inbox" with the address, "Resend email" (disabled with a countdown during the cooldown), "Use a different email". Opening the link shows "Email verified" and continues to onboarding.
- **Forgot / reset:** email field → "If that email has an account, a reset link is on its way." Reset: new password twice → "Password changed" → log in.
- Errors: field errors under the field (linked with `aria-describedby`); a problem's `detail` above the button; 429 shows "Too many tries. Wait a minute and try again." with the wait time when the server gives one. Logging in unverified goes to the verify screen.

### Onboarding

```
┌───────────────────────────────────────────────┐
│ Step 1 of 3                         Skip      │
│                                               │
│ What should we call you?                      │  Display type
│ Artist name [                     ]           │
│                                               │
│                              [Continue]       │
└───────────────────────────────────────────────┘
 centred card, max 520px; phone full width with the button pinned above the keyboard
```

1. **Artist name:** required.
2. **How you write:** language chips (Roman Urdu, English, Punjabi, Urdu script; Roman Urdu and English preselected) and genre chips as toggles, plus "Add your own" for custom languages and genres.
3. **Picture and bio:** both optional; the picture uploads on pick. "Finish" saves everything and goes to the studio home, or, when the visitor arrived from the landing site, to the first song made from their bars.

"Skip" on step 3 finishes without a picture or bio. The step count is real progress, so it is shown.

### Dashboard (songs)

```
desktop
┌──────────────────────────────────────────────────────────────────────────────┐
│ Songs                                                                        │ Display
│ ⌕ Search        [All] Idea  Writing  Recording  Mixing  Finished   Sort: Recent ▾ │
├────────────────────────────────────────────────────────┬─────────────────────┤
│ ┌──────────────────────┐ ┌──────────────────────┐      │ Recent              │
│ │ Wohi Log             │ │ Raat ki baat         │      │ Accepted a hook     │
│ │ fake friends, success│ │ late nights, grind   │      │ suggestion · Wohi   │
│ │ ▰▰▰▱ Writing         │ │ ▰▰▱▱ Recording       │      │ Log · 2h            │
│ │ 92 BPM · edited 2h   │ │ 84 BPM · edited 1d   │      │ Take 3 recorded ·   │
│ └──────────────────────┘ └──────────────────────┘      │ Raat ki baat · 1d   │
│  3 columns of cards (desktop), 2 (tablet), 1 (phone)   │ 320px rail          │
└────────────────────────────────────────────────────────┴─────────────────────┘
```

- Card: title (Heading), brief theme (Body, `ink-soft`, one line), progress strip of four segments (brief, lyrics, takes, mix; filled when that part exists), status, BPM and last edited (Data). Click opens the studio on the tab where work last happened.
- Status filters are a toggle group with the songs spec's five statuses: Idea, Writing, Recording, Mixing, Finished (`shared/src/contracts/songs.ts`).
- Search filters as you type (debounced 250ms), matching title and theme.
- Empty: "No songs yet. Start with one line about what you want to say." with an inline input and "Start writing".
- Phone: the activity rail moves under a "Recent" tab above the list; cards are full width.

### Studio

The heart of the app. One route per song. The four-tab frame sketched below is retired: the shell (top bar, rail, transport, timeline) and every step page are [Studio v2](#studio-v2-the-hybrid-studio). The sections below keep what each page still does (autosave, the editor, take pages, History); where they disagree with Studio v2, Studio v2 wins.

```
desktop
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ← Songs   Wohi Log ✎  Writing ▾ │  Write  Record  Mix  History │ Saved ✓ │ Beat ▾  ◯ │ studio bar 56
├────────────┬───────────────────────────────────────────────────┬─────────────────────┤
│ left rail  │                 main area (per tab)               │ right panel (per    │
│ 232        │                                                   │ tab) 360, collapses │
├────────────┴───────────────────────────────────────────────────┴─────────────────────┤
│ transport 64                                                                         │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- Studio bar: back, title (rename in place), status menu, tabs, autosave state ("Saving…", "Saved ✓", "Offline, changes kept here"), the song's beat (picker), avatar.
- Autosave conflict (another tab saved first): a banner "This song changed in another tab. Reload to see it." with "Reload" and "Keep mine as a version".
- Keys: see the Studio v2 keyboard map (1 to 6 and Ctrl/Cmd+1 to 6 for the steps, N next, T timeline); Ctrl/Cmd+S save a named version, Ctrl/Cmd+\ toggle the right panel, ? shows all shortcuts.

#### Write

```
┌────────────┬───────────────────────────────────────────────────┬─────────────────────┐
│ Brief      │ Hook · 4 bars                                  ⋯  │ Co-writer  Rhymes  │
│  theme     │  1 Gira tha jab, koi na bana mera ya̲a̲r̲     11  A   │ Flow               │
│  mood      │  2 Aaj wohi log kehte, bhai tu toh hai sta̲r̲ 12  A  │ ─────────────────── │
│            │                                                   │ ┌ co-writer chat ┐ │
│ Sections   │ Verse 1 · 8 bars                               ⋯  │ │ ...            │ │
│  Hook    4 │  3 Phone pe phone, har taraf unka sh̲o̲r̲      9  B   │ │                │ │
│  Verse 1 8 │  4 Main wohi hoon, bas mic pe thoda aur z̲o̲r̲ 12  B  │ └────────────────┘ │
│  + Section │  5 Write a bar                                    │ [Rewrite][Punch up]│
│            │                                                   │ [Continue][Hook]   │
│ Notes      │                                                   │ Ask anything… [→]  │
└────────────┴───────────────────────────────────────────────────┴─────────────────────┘
```

- Left rail: the brief (theme, mood, tone, story, notes; edit in place), the section list (click to jump, drag to reorder, bar counts), creative notes.
- Main: the lyric sheet on `page`, sections and bar rows. The beat can loop under it from the transport.
- Right panel tabs: **Co-writer** (chat plus bar-tool buttons that act on the selected bars: Rewrite, Punch up, Continue, Hook, Titles, Structure, Feedback; pending suggestion cards pin above the chat), **Rhymes** (rhyme finder for the selected word), **Flow** (flow panel).
- Selecting bars shows a small floating toolbar above them: Rewrite, Punch up, Continue, Rhymes.
- AI budget: when the day's budget is nearly used, the co-writer shows "A few requests left today" in `warning`; when it's used up, the tools disable with "Back at <time>", using the reset time the API returns.
- States: empty draft ("Start with a line. Rhymes light up as you write."), co-writer error (the problem's `detail` in the chat with "Try again"), offline (editing continues, saving resumes).
- Phone: the sheet is full width; the right panel becomes a bottom sheet opened from a toolbar that sits above the keyboard (Co-writer, Rhymes, Flow, Sections). The left rail becomes a sheet from the title.

```
phone
┌──────────────────────────┐
│ ← Wohi Log      Saved ✓ ⋯│
│ Write Record Mix History │ segmented, scrolls if needed
├──────────────────────────┤
│ Hook · 4 bars            │
│ 1 Gira tha jab, koi na   │
│   bana mera ya̲a̲r̲   11 A  │
│ 2 Aaj wohi log kehte,    │
│   bhai tu toh hai sta̲r̲   │
│                  12 A    │
├──────────────────────────┤
│ ✦ Co-writer  Rhymes Flow │ toolbar above keyboard
├──────────────────────────┤
│ ▶ 00:12  Wohi Log beat   │ mini transport
└──────────────────────────┘
```

#### Record

Superseded by Studio v2 → Record page (Booth); kept for the take list, states and phone notes that still apply.

```
┌────────────┬───────────────────────────────────────────────────┬─────────────────────┐
│ Lyrics     │ timeline: Beat / Main / Double / Ad-lib lanes      │ Takes               │
│ (teleprom- │                                                   │ ▸ Take 3 · Main ✓   │
│  pter)     │                                                   │   delivery map      │
│ 1 Gira tha │                                                   │   "Bar 3 rushes"    │
│ ▶2 Aaj wohi│   current bar follows the playhead                │ ▸ Take 2 · Ad-lib   │
│ 3 Phone pe │                                                   │ ▸ Take 1 · Double   │
│            │                                                   │ [Upload a take]     │
├────────────┴───────────────────────────────────────────────────┴─────────────────────┤
│ ⏮ ▶ ■ ⟲ │ 002.3.1 │ 92 BPM ♩ count-in 🕪 │  ⏺ REC  │ Main ▾ │ in ▮▮▮▯                 │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- Teleprompter: the bars in Lyric type without rhyme marks (delivery is the focus here); the current bar is `ink` and enlarged 10%, the others `ink-faint`. Follows the beat grid when lyrics are aligned, otherwise the artist scrolls.
- Before recording, the record slot asks for what's missing in order: a beat ("Pick a beat"), microphone permission ("Allow the microphone"), latency calibration ("Check timing, 10 seconds").
- Recording: count-in overlay, the `rec` dot blinking with elapsed time, the lane's red edge, input meter live. Stop (Space or the button) ends the capture and opens the review (Keep, Keep and record again, Discard); nothing uploads until the artist chooses Keep, then the job progress shows under the take.
- Take list: each take with role, date, duration, waveform thumbnail, a star for the chosen take per role, and its delivery map once analysis finishes. Compare: select two takes to play them A/B from the same bar.
- States: mic denied ("The browser blocked the microphone. Allow it in the address bar, then try again."), no input signal for 3s ("No sound coming in. Check the mic."), clipping ("Too loud: turn the input down" in `warning`), upload failed (the take stays local with "Retry upload"), analysis failed (map shows the error with "Try again").
- Phone: the timeline shows one lane at a time (lane picker); the teleprompter takes the top half; the record button is 64px in the mini transport.

#### Mix

```
┌───────────────────────────────────────────────────────────────────┬──────────────────┐
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌────────┐                    │ Engineer notes   │
│ │ Beat │ │ Main │ │Double│ │Ad-lib│ │ Master │                    │ "The vocal sits  │
│ │ ...  │ │ ...  │ │ ...  │ │ ...  │ │ −14.1  │                    │  under the beat  │
│ │      │ │      │ │      │ │      │ │ LUFS   │                    │  in bars 5–8."   │
│ └──────┘ └──────┘ └──────┘ └──────┘ └────────┘                    │                  │
│ [Before | After]  Match loudness ☑          [Render mix]          │ Renders          │
│ job progress for the current render                                │ ▸ Master v2 ⤓    │
└───────────────────────────────────────────────────────────────────┴──────────────────┘
```

- Channel strips for the beat and each role with a chosen take. Under them, the effects rack: one card per effect in chain order (Enhance: the selected track's vocal chain; Mix: reverb, delay, beat ducking, stereo, master tone, master limiter and loudness). A card is `surface` with `radius-md`, a 4px top edge and icon in its family colour (see Effect families), a `raised` header with the step number, the effect's name in Heading type, the family name and a one-line description, and the on/off switch (a lock and "Always on" for the limiters). A bypassed card's body drops to 45% opacity and the header says "Bypassed". Knobs carry their label above, an "A", "M" or filled "Override" marker, and a reset under an override. EQ cards draw a response curve (20 Hz–20 kHz, ±18 dB) and the compressor a transfer curve, both on `page` with the family stroke. The grid is three columns on desktop, two on tablet and one on phone.
- Two tabs: Enhance (one track at a time, solo preview) and Mix (the whole song and the master section).
- Every sound is a server render. Playback uses the last ready render; while a new one renders, a "You're hearing the previous render" badge shows, and the new render swaps in when ready.
- "Render mix" (the console's master section, see Studio v2 → Mix page) and "Master" are separate actions (accent on the one the artist runs); renders list with loudness, date and download.
- Before / After is level-matched by default, with a scope: Vocal (raw take vs processed), Mix (bypass vs processed), Master (mix vs master).
- States: no takes ("Record a main take first", linking to Record), rendering, render failed, settings changed since the last render ("Render again to hear these changes"); a master whose settings differ from the mix is labelled "Settings changed since this master".
- Phone: one strip at a time in a horizontal scroll-snap row with the master pinned at the end; engineer notes and renders move under a tab.

#### History

```
┌────────────┬───────────────────────────────────────────────────┬─────────────────────┐
│ Versions   │ Compare: Draft now  ⇄  "Before the hook change"   │ Suggestions         │
│ ● Draft    │  side by side, word-level diff, rhyme marks kept  │ ✓ Punch up bar 3    │
│ ○ Before…  │                                                   │ ✕ Rewrite bar 7     │
│ ○ Auto 2h  │                                                   │ ✓ Hook idea         │
│            │                         [Restore this version]    │                     │
└────────────┴───────────────────────────────────────────────────┴─────────────────────┘
```

- Versions list (named and automatic) with time; pick any two to compare. Restoring creates a new version first, so nothing is lost.
- Suggestion history: every suggestion with its status (accepted, edited, rejected), original and proposal, filterable.
- Phone: versions list first; compare opens full screen, stacked rather than side by side.

### Beats library

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Beats                                                         [Upload beat]  │
│ ⌕ Search   Mood ▾   Genre ▾   BPM 70 ━━●━━━━●━━ 110   Key ▾                  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ▶  ▁▃▅▇▅▃▁▃▅▇▅▃  Raat Drill        92 BPM ✓   F♯ min   dark, drill    2 songs│
│ ▶  ▁▂▅▆▅▂▁▁▄▆▄▁  Lahore Lo-fi      84 BPM ?   A min    chill          —      │
│ ⟳  shimmer        Upload_03.wav    Finding the tempo…                          │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Rows: play, waveform thumbnail, title, BPM (✓ confirmed, ? detected only), key, tags (real filter tags), songs using it. Row menu: rename, edit tags, confirm BPM, use in a song, delete (blocked with a reason when a song uses it).
- Detail drawer (sheet on phone): large waveform, BPM confirm with tap tempo, key, tags, analysis status.
- Upload: drag anywhere on the page or the button; rights reminder "Only upload beats you own or have a licence for."
- Empty: "Your beats live here. Upload one you own or have a licence for." with "Upload beat".
- Phone: cards with play, title, BPM and tags; filters in a sheet.
- From a song: "Matches for this song" lists beats ranked by the beats module's matching, each with the reason ("Close to your 90 BPM, mood: dark").

### Profile

- A single column (max 640px): photo (upload, crop to square, remove), artist name, bio (with a character count), genres and languages as toggle chips.
- "Save changes" (accent) appears when something changed; leaving with unsaved changes asks first.
- Phone: same column, save button pinned at the bottom.

### Settings

Pages with a section nav on the left (desktop) or a list of sections (phone): `/settings/account`, `/settings/sessions`, `/settings/whatsapp` (listed only when the server has WhatsApp on), `/settings/appearance`.

- **Account:** email (shown), change password (current + new), delete account. The AlertDialog states what is deleted (songs, takes, beats, mixes) and that it can't be undone, and asks for the password and an "I understand" checkbox.
- **Sessions:** the devices signed in, with "Sign out" for each and for all other devices.
- **WhatsApp:** one card. Not linked: "Connect WhatsApp" and "Get a code"; the code shows large with a countdown, "Send `link 123456` to <bot number> on WhatsApp", Copy and "Open WhatsApp" (a `wa.me` link with the command typed in). Linked: the masked number, "Connected on <date>" and Unlink, which asks first.
- **Appearance:** theme (System, Light, Dark), single-key shortcuts, lyric text size (S, M, L), "Always show rhyme letters".

The audio device and latency calibration live on the record screen; the AI budget meter lives in the co-writer header. A credits link opens `/credits`, the public page listing the data licences.

### 404

```
┌──────────────────────────────────────────────┐
│ BARZ                                         │
│                                              │
│ Nothing at this address.                     │  Display
│ The link may be old or mistyped.             │  Body, ink-soft
│                                              │
│ [Back to your songs]                         │
└──────────────────────────────────────────────┘
```

- Signed out, the button reads "Go to log in". A song that doesn't exist or isn't yours shows the same page (the API answers 404 for both).

### Studio v2 (the hybrid studio)

The approved direction for the studio, from the hybrid prototype: the fullness of a session (a timeline and a console a real studio has), the guidance of a journey (the song always says what comes next), and the look of a notebook (paper page, margin notes, a booth teleprompter). It replaces the four-tab studio above in slices (see "Migration slices" below); until a slice lands, the page it replaces renders unchanged inside the new shell.

```
desktop (1440)
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ‹  BARZ │ Naukri  88 BPM · F minor · Raat Ki Shift      Saved ✓  Brief Beat … ◯     │ top bar 56
├──────────────────────────────────────────────────────────────────────────────────────┤
│ ◑ Idea ─ ● Beat 1 ─ ◑ Write 2 ─ ○ Record 3 ─ ◌ Stems 4 ─ ○ Mix 5 ─ ○ Release 6   [✦ Next ▸ N]  │ rail 52
│   Brief   12 of 16    No takes     Optional    Needs a    Not mastered               │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                │                     │
│        the step's page (today: the existing tab page)          │ side panel (Write)  │
│                                                                │                     │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ Timeline  24 bars · 1:05 · 4/4                                  [resize ═]   close  │ dock, 300
│ BAR  1    5    9    13   17   21                                                      │ ruler
│ SONG [Hook 4][Verse 1 8 ][Verse 2 8 ]                                                 │ sections
│ Beat ▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁▃▅▇▅▃▁                                                       │ beat peaks
│ Main      [Take 3 ▁▃▅▃▁]                                                              │ take lanes
├──────────────────────────────────────────────────────────────────────────────────────┤
│ ▶ ■  0:25.6  010.2.3 │ 88 BPM ♫ Raat Ki Shift          Space play · 1–6 steps · N  [Timeline T] │ transport 60
└──────────────────────────────────────────────────────────────────────────────────────┘

phone (390)
┌──────────────────────────┐
│ ‹ Naukri          ✓ ⋯ ◯  │ top bar 52
│ 3/7 Write · 12 of 16 ⌄ [Next]│ rail 58: compact line + seven segments
│ ▬▬ ▭▭ ▬▬ ▭▭ ▭▭ ▭▭          │
├──────────────────────────┤
│ the step's page          │
├──────────────────────────┤
│ ▶ 0:25.6  Raat Ki Shift ≡│ transport; ≡ opens the timeline sheet
└──────────────────────────┘
```

**Layout.** One column of fixed chrome around the page: the top bar, the progress rail under it, the page, the timeline dock (when open) and the transport bar at the bottom. The app's left navigation is not shown inside a song: the back link ("Songs") and the wordmark go home. The dock pushes the page up rather than covering it: the page area shrinks by the dock's height, so nothing behind the dock is unreachable. The Write side panel (co-writer, flow) keeps its place on the right at 1280 px and above.

**Top bar.** Back link "Songs", the wordmark (desktop), the title (renamed in place) and a meta line in Data type (beat BPM · key · beat title, or "No beat yet"), the status menu, then on the right the save state, Brief, Save version, Beat, Co-writer, Flow, History (a link), the song menu and the avatar menu. On a phone the labels collapse to icons (still named for screen readers), the save state keeps only its tick while saved, the wordmark hides and the meta line moves under the title.

**Progress rail.** The rail is the navigation (`<nav aria-label="Song">`). Six steps in order: Idea, Write, Record, Stems, Mix, Release, joined by short connectors (a connector after a done step is `ink-faint`, otherwise `line`). Each step is a link (Idea is a button that opens the brief) with a 16px status dot, the name in UI type, its number key in Data type (`ink-faint`), and a status line in Data type under it. The step for the current page has `aria-current="step"`, a `surface` fill and a 1px `line` inset ring; the dots say where the song is, the highlight says where the artist is. Below 1240 px the status lines hide and the Next button shows its short label.

| Dot | Look | Meaning |
|---|---|---|
| done | filled `ink` with a check | the step's evidence exists |
| partial | half filled `ink` | started, not enough yet |
| optional | dashed `control` ring | nothing needed; the step is a tool, not a gate |
| working | `ink` ring spinning (still under reduced motion: a static ring) | a job for this step is running |
| todo | `control` ring | not started |

Status is never colour alone: the dot shape differs and the status line says it in words.

Step statuses come from the song (`GET /songs/{id}`: brief, `milestones`, `beat`, `status`), the live editor draft, the song's takes (`GET /songs/{id}/takes`), the artist's stem splits (`GET /stem-splits`, the ones whose `source.song_id` is this song) and the song's masters (`GET /songs/{id}/mix/renders?kind=master`, polled while one renders; a ready one counts as mastered before the song's milestone catches up). No server field is added. The rules are the pure `deriveStepStatuses` in `client/src/features/studio/lib/song-progress.ts`:

| Step | done | partial | working | optional | todo | Status line |
|---|---|---|---|---|---|---|
| Idea | the brief has a theme, story or notes (the server's `idea_described`) | — | — | — | otherwise | "Brief written" / "Add the brief" |
| Beat | a beat is linked | — | the linked beat is still processed or measured | — | no beat | "100 BPM, Raat Ki Shift" / "Finding the tempo" / "No beat yet" |
| Write | at least 16 filled bars (`WRITE_LYRICS_MIN_BARS`, the dashboard's write step) | 1 to 15 filled bars | — | — | no filled bars | "24 bars" / "12 of 16 bars" / "No bars yet" |
| Record | a main take that didn't fail (`has_main_take`) | takes exist, no main one yet | — | — | no takes | "Main take kept" / "3 takes, no main yet" / "No takes yet" |
| Stems | a split from this song is ready | — | a split is queued or running | no split, or only failed ones | — | "4 stems" / "Splitting" / "Optional" |
| Mix | a mix render exists (`has_mix`) | — | — | — | otherwise | "Mixed" / "Needs a take" / "Ready to mix" |
| Release | a master exists (`has_master` or a ready master), or the song is `finished` | — | a master is queued or running (wins over done) | — | otherwise | "Mastered" / "Finished" / "Mastering" / "Ready to master" (mixed) / "Not mastered" |

A filled bar is one with at least one non-space character, as the server's `draft_stats.bar_count` counts it; the rail counts the live draft so it moves while the artist types.

**Next action.** One primary button at the right end of the rail: the single best next action for the song as it is now. It never blocks: every step stays reachable from the rail and the keys. `N` runs it. The rows are checked in order and the first match wins (the pure `decideNextAction`, same file):

| # | When | On the step already? | Label (phone label) | What it does |
|---|---|---|---|---|
| 1 | no brief and no filled bars | — | Write the brief (Brief) | opens the brief sheet |
| 3 | no beat and no main take, except on Write with fewer than 16 filled bars | not on Beat | Next: Beat (Beat) | goes to Beat |
| 3b | the same | on Beat | Pick a beat (Beat) | focuses the first beat to pick, or Upload a beat |
| 2 | fewer than 16 filled bars | not on Write | Next: Write (Write) | goes to Write |
| 2b | fewer than 16 filled bars | on Write | Write with the co-writer (Co-writer) | opens the co-writer pane |
| 4 | no main take | not on Record | Next: Record (Record) | goes to Record |
| 4b | no main take | on Record | Record a take (Record) | goes to the booth (`/record#booth`) and focuses its first control |
| 5 | no mix render | not on Mix | Next: Mix (Mix) | goes to Mix |
| 5a | no mix render, and the song has no mix yet | on Mix | Create the mix (Create) | creates the mix from the starred take of each role, else its newest ready one, the same action as the page's "Mix this song" (the page registers it as the session's step action, and one create runs at a time). While the create runs it reads "Creating the mix" (Creating), and while a take is still being processed or analysed "Analysing your takes" (Analysing); both are disabled until the work ends, and a failed create toasts and brings "Create the mix" back |
| 5b | no mix render, and the mix exists | on Mix | Render the mix (Render) | runs the master section's Render mix (registered the same way). While the mix is still loading, or failed to load, it focuses the page |
| 6 | no master | not on Release | Next: Master (Master) | goes to Release |
| 6b | no master | on Release | Master the song (Master) | runs the Release page's Master the song (the page registers it as the session's step action; a master already rendering focuses the Master panel instead) |
| 7 | not `finished` | — | Mark as finished (Finish) | sets the status to `finished` and says "Saved a version: Finished" (or the cap message) |
| 8 | `finished` | — | Listen to the master (Listen) | goes to Release |

Stems never appear in the table: splitting is optional.

**Step guide.** One Label line in `ink-soft` under the rail on each step's own page (not on take pages or History): what the step wants and what comes next, from the pure `stepGuide` in `client/src/shared/studio/step-guide.ts`. On Record: "You're rapping over Raat Ki Shift. Your voice is saved on its own; the two are blended in Mix." The shell draws it, so the step pages don't repeat it.

**Headings in the artist's voice.** Each step page leads with a small context line (Data type, `ink-faint`, the facts: "Draft 7 · edited 4 min ago · Hook and Verse 1 are down") above a Display heading in Roman Urdu that says the job: "Verse 2 likho.", "Verse 2 record karo.", "Awaaz ko beat mein bithao.", "Sun lo, phir bhej do.". These arrive with each page's slice; the shell slice keeps the existing headings.

**Timeline dock.** Available on every step: `T`, or the Timeline button at the right of the transport bar. Desktop: a panel docked above the transport bar, 300px by default, resized by dragging its top edge (a `separator` that also takes Arrow Up/Down in 24px steps), from 160px to 60% of the window; height and open state are remembered per device (`barz:timeline`). Phone: a bottom sheet over the page (one sheet at a time; opening the steps sheet closes it) that shows one lane at a time, picked from a "Lane" row of 44px pills (Beat, Main, Doubles, Ad-libs, then the open split's stems; the first lane with takes, else Beat, to start). On touch the 24px M and S boxes keep the 50px lane and take a 44px tap through a pseudo-element.
- Header: "Timeline", then bars · length · meter in Data type, and a close button.
- Ruler: bar numbers from the beat's BPM (4/4), seconds when the song has no beat; clicking it moves the playhead.
- Song row: the draft's sections laid end to end from bar 1, each as wide as its bar count, named as in the editor ("Verse 2"). An empty section shows "not written" in `ink-faint` with a dashed edge.
- Lanes: a 164px header column (96px phone) with the lane's icon, name, take count (desktop) and the M (mute) and S (solo) toggles (`aria-pressed`, "Mute Main", "Solo Main"; on a phone they sit under the name); then the lane. Beat: the beat's peaks across its length. Main, Doubles, Ad-libs: each ready take of that role as a clip at its beat time (`offset_ms`), drawn from its peaks, named "Take 3". Vocals, Drums, Bass, Other: the open split's four stems (see Stems page), after the take lanes while a split is open; with a split open and no beat, the lanes still show (the Beat lane says "No beat yet").
- Each lane plays one take on the shell transport: its starred (best) take, else its newest ready one, the take a new mix would pick (`lanePlayback` in `timeline-layout.ts`), so stacked takes of one verse never sound together. The other clips draw at 55% opacity. A clip opens its take page; the star at its left corner stars or unstars it (`PATCH /takes/{id}` `is_best`).
- Mute, solo and volume are one state for the song (`shared/studio/lane-mix.ts`), shared by the lanes and the stems tray: mute wins over solo, and while any lane is soloed only soloed lanes sound (a soloed stem silences the beat and the takes too). A silent lane draws at 45% opacity. The Console's strips share it too.
- A take being recorded grows live on its lane as a `rec` clip ("REC", 2px `rec` border, its waveform drawn in `rec` from the captured samples), starting where its first sample sits, during the count-in; after Stop it stays as "New take" until Keep or Discard, then the kept take joins the lane once processed (the takes list polls while one is processing).
- A loop on the transport draws as a band across the lanes.
- The playhead is one `ink` line across the ruler and lanes, driven by the shared transport.
- Empty: with no beat, the lanes say "Pick a beat to see the song on a timeline" with the Beat action.
- The Write page's bar numbers move the playhead and the bar under it is marked while playing (see Write page below). A seek made before the beat has loaded keeps its place for the first play.
- With the Mix console docked, the dock compacts to 160px, or the height last dragged beside the console (its own remembered height comes back when the console hides or the artist leaves Mix).

**Transport bar.** 60px, `surface`, top border `line`: play/pause (a 40px round `ink` button), stop, the clock (`0:25.6`) over the musical position (`010.2.3`) in Data type, the position slider (seeks on the press and follows a drag), the beat's BPM and title, the key hints (desktop) and the Timeline toggle with its `T` key. Loop (`L`, after stop): loops the section under the playhead (the last section when the playhead is past them all), moving the playhead to its start when it is outside; a "Loop bars 5–8" readout shows while it is on, it needs the beat's BPM and a section, and it is off while a take records. The shell owns one transport for the song (`StudioSession`): the beat's sync copy and each lane's playing take, decoded when the Record step opens or the first time anything plays (nothing autoplays) and kept in step with the takes after that, muted by the lanes' mute and solo. While the booth records, the play button becomes "Stop recording" (`destructive`), Space stops the take and the sources hold still. Pages that own their own player keep it: the take pages under Record (a take, its analysis, A/B and compare), which audition one or two takes on their own with nudge, A/B switching and bar play, and Release, which auditions one finished file (the master) against another (the mix) at matched loudness, not the session's lanes; on those pages the shell's play, stop, loop, clock and Space are hidden (the bar says "This page has its own player") and the shell's transport stops on arrival, so two players never sound at once.

**Write page.** The first step page on the new shell (slice 2). It keeps the editor, autosave, highlights, selection, the flow panel and the rhyme finder as they were; what changes is the page around them.
- Paper: the lyric sheet sits on a `surface` page (1px `line` border, `radius-md`, soft shadow) centred on the `page` background, `max-w-lyrics`; on a phone it runs edge to edge with an 8px gutter.
- Context line, Data type in `ink-faint`: "Draft 7 · edited 4 min ago · Hook and Verse 1 are down" (the draft revision, or "New draft"; the last confirmed save; the written sections, named as in the editor, as a count past three, or "Nothing down yet").
- Heading, Display type, `lang="ur-Latn"`: the pure `writeHeading` in `client/src/features/songs/lib/write-heading.ts`, first match wins: no filled bars → "Pehla bar likho."; a section with no filled bars → "<its name> likho." ("Verse 2 likho."); 16 or more filled bars → "Likh liya. Ab record karo."; no hook or chorus section → "Hook likho."; otherwise "Agla verse likho.".
- Flow strip (lyric-engine, the `EditorLegend` slot) under the heading: a 3px-gap row of 6px columns, one per written bar, as tall as its syllables (full height at 20), coloured by the bar's rhyme family while Rhymes is on and `ink-faint` otherwise; then the syllable range and "Scheme AABB CCDD" (one letter group per written section) in Data type; then the Rhymes switch and the family legend.
- Bar numbers: a click selects the bar (as before) and, with a beat BPM, moves the playhead to the bar's start: bars run end to end from bar 1 (on the beat's first downbeat) exactly as the timeline lays them out (an empty section takes one bar), through `barStartSeconds` in `client/src/shared/studio/draft-bars.ts`. While the transport plays, `barIdAtSeconds` marks the bar under the playhead: a 4px `ink` bar at the row's left edge, a `raised` row and a bold number, with `aria-current`.
- The margin: at 1280 px and up the side panel is the page's margin, `page` background with a dashed `line` rule, holding the co-writer or the flow panel. The co-writer's latest feedback (the newest `info` suggestion) is pinned beside the lyrics: each report item sits under the first bar it names, `ink-soft` Label type behind a 2px `ink-faint` rule, with "See new wording" opening its rewrite's compare view in the co-writer.
- The writer loop's progress card (verse, hook, chorus) renders on the paper under the lyrics while the margin co-writer runs it; "Why this won" stays in the compare view. Below 1280 px the card stays in the tool's form inside the sheet.
- Phone (below 768 px): the co-writer and flow panels open as a bottom sheet, 85% of the screen tall.

**Beat page.** The Beat step (`/songs/{id}/beat`, `client/src/features/beats/routes/beat-step-page.tsx`), before Write. It plays on its own transport, like a beat's own page, so the shell's player is hidden here.
- Header: "Beat chuno." (no beat) or "Beat set hai.", "Upload a beat", and with no beat "Record without a beat", which goes to Record.
- With a beat: its name, "Remove from this song", the waveform on its grid with Play and the click, and the Tempo panel (confirm, tap, ×2, ÷2).
- "Your beats" / "Use another beat": the picker's Best fits and Library, each beat with a play button. A preview stops the song's beat.
- Progress reads "Preparing the beat", "Waiting to find the tempo", "Finding the tempo and key" (`BeatProgress`, the same `WorkStatus` line); the beat plays while its tempo is still being found.
- An uploaded beat joins the song by itself once the server can use it (the API links only ready beats).
- The rail's line is "No beat yet", "Finding the tempo" while it is measured, then "100 BPM, Raat Ki Shift".

**Record page (Booth).** The Record step (slice 3): the record screen and its own player are retired; the booth records on the shell's transport. `/record/new` redirects to `/record#booth`, and the Next button's "Record a take" goes there too and focuses the record button.
- Layout: from 1100 px of page width, two columns that fill the window without a page scroll: the booth (stage, then controls) and a Takes column that scrolls on its own, 340 px wide until the artist drags its left edge (280 to 640 px, arrow keys too, double-click resets; remembered per device in `barz:takes-width`; the booth always keeps 760 px less the gaps). Narrower, one column: stage, controls (record button first on a phone), takes. The co-writer and flow panels stay closed here until the artist opens them, whatever was open on the other steps.
- Heading (`h1`, `lang="ur-Latn"`, for screen readers only; the stage is the page): the pure `boothHeading` in `client/src/features/recordings/lib/booth.ts`, first match wins: no filled bars → "Pehle likho, phir record karo."; no main take that didn't fail → "<section at the start bar> record karo." ("Verse 2 record karo."; "Pehla take record karo." without one); several main takes, none starred → "Sabse acha take chuno."; no double → "Ab doubles record karo."; no ad-lib → "Ad-libs daalo."; otherwise "Awaaz pakki. Ab mix karo.".
- Stage: one `surface` panel with a `line` edge (`rec` while recording). Chips over its corners: "Main · next is Take 4" ("· from bar 5" when the take doesn't start at bar 1; "Main · Take 4" while recording and in review) and "REC 0:12.6" with a `rec` dot that blinks while recording (still under reduced motion).
- Teleprompter: the written bars centred under their section names (Label), the bar under the playhead bold `ink` at 1.5 times the lyric size and resting about a third of the way down, the rest `ink-faint` at 1.15 times and fading out at the top and bottom. It scrolls itself, never the page. A line is a button that makes its bar the start bar and moves the playhead there.
- Waveforms, behind the lyrics on one canvas (`stage-waveform.tsx`): the beat as dim `ink` bars; under it the voice, `ink` up to the playhead and `ink-faint` after it; bar lines and bar numbers along the bottom; about five bars wide (three on a phone). The playhead runs to the middle, then the music scrolls; with reduced motion it turns pages instead. The voice is the take being recorded or reviewed, else the chosen lane's starred or newest take. The playhead is `rec` while recording.
- Count-in: a Display-size count (4, 3, 2, 1) over the middle of the stage.
- Controls: left, the lane as a segmented control (Main, Double, Ad-lib) and Booth settings; centre, the 80 px record button (a `rec` circle; a `rec` square that stops while recording) with "Record · R" under it; right, the Count-in and Click toggle chips and the input meter (segments and the last second's peak in dB; "Too loud" when it clips), or "Use my microphone" until one is open. Pressing Record or `R` on a fresh page opens the microphone, loads the beat and records.
- Booth settings (a popover): the beat being recorded over, input, latency with Calibrate, start bar, count-in length.
- Notes appear between the stage and the controls only when needed: a blocked microphone, no beat, a beat that isn't ready, Bluetooth, voice processing left on, private browsing, 30 seconds left.
- Pro controls: closed by default, so the booth stays clean; the "Pro controls" chip by Booth settings or `P` opens one `surface` panel between the stage and the controls, and the browser remembers it. Three modules in a row from 1100 px (stacked below), small Data-type labels, `sm` knobs:
  - Punch in and out: a switch, From bar, to bar, Pre-roll (none, 1 or 2 bars) and Loop. The bars are marked on the stage's voice band between an IN and an OUT flag (`ink`, `rec` while recording), and the take chip says "bars 5–8". The pre-roll takes the count-in's place, with the same countdown. With Loop the caption counts the passes, and the review lets the artist hear each pass, then "Keep all 3" or "Keep only pass 2".
  - Headphones: Beat, Click, Voice and Reverb knobs and the Hear myself switch (off on every visit), with one line on headphones, delay and Bluetooth.
  - Input: the Gain knob, a 40-segment meter after it with the peak held, a clip light that stays lit until pressed, a bar under the meter marking the −18 to −6 dB target, a switch each for echo cancel, noise cut and auto gain whose word is what the browser really gave ("stays on" in `warning` when it refused), and a line of facts: sample rate, channels, round trip (estimated or measured), device. While this panel is closed, the small meter names a gain that isn't 0 ("In +6 dB").
- Review replaces the controls: "Play over the beat" ("Play the take" without a beat) plays the new take from its first sample, count-in included, to its last, over the beat and the other lanes; the lane's old take stays silent while a new one records or is reviewed; Keep, Keep and record again, Discard.
- "Play the main take with the beat" heads the Takes column, and every row has its own play button: each plays that take and the beat alone, from the take's first sample to its last, and clears a loop left on. A take kept or uploaded on this device plays at once from the device's copy, before the server has processed it.
- Takes: grouped by lane, the starred take first, then the newest. A row is the star (one per lane; it goes to the console), name (a link to the take), time, length, a "…" menu (Open details, Edit, Lane, Delete, which asks first), a small waveform and one line from the analysis. The lane's first take names the bar furthest off its pocket ("Bar 6 lands about 60 ms early") with a tick per word, coloured early or late; the others say how the take sits ("Sits 12 ms late, tight to 18 ms"). While the server works, the line is a `WorkStatus` (`shared/ui/work-status.tsx`): a spinner, the stage the API reports ("Getting your take ready", "Waiting to check timing", "Checking timing and matching lyrics"), the time so far and "You can play it and keep working."; never a percentage. "Saving your take" shows in the review while it uploads. Failures are said as they are. A star, a lane move and a delete show on the press. The pure rules are in `lib/take-insight.ts`.
- Compare turns the stars into checkboxes; two picks offer Compare A/B and Compare delivery. Upload asks how the file lines up with the beat, then for the file.
- The start bar picks the beat's grid downbeat for the take. Every bar number in the studio (the teleprompter, the timeline ruler and song row, the Write page's playhead, the loop and the transport's musical position) counts from the same place: bar 1 sits on the beat's first detected downbeat, at the beat's BPM (0 s until the beat's analysis is read). The pure `barClock` in `client/src/shared/studio/draft-bars.ts` builds it and `useBarClock` hands it out, so a beat with a pickup before its first downbeat lines up everywhere.

**Take editor.** `client/src/features/take-editor/`, a full-height view under Record with its own player. Below 768 px it says to open the take on a bigger screen.
- Top: "Edit Take 3", the save state and Save as new take (the view's one accent button). Under it the tools: play, stop, loop and the position; Split, Delete, duplicate, mute; undo, redo; Snap (Off, 1/4, 1/8, 1/16); zoom; and Fix timing with its bar count when the analysis found bars to fix.
- Timeline: bar ruler, the beat in `ink-faint`, the vocal in `ink` on `raised` regions with a `control` edge (`ink` when chosen, dashed when muted), bar, beat and snap lines over both. The original take stays behind the regions in `line`, so a hole or a move shows what was there. A moved region carries its shift ("+38 ms"). Grid lines use the tempo measured between the beat's downbeats, so the last bars line up too.
- A click places the playhead and chooses the region. Dragging a region moves it, dragging an edge trims it; both snap to the grid or to where the audio was recorded, and Alt turns snapping off. Ctrl and the wheel zoom.
- Bottom: the chosen region's place, length, shift and gain. After a save: "Saved as …", Use this take, Open it.
- Keys: Space play, Enter stop, L loop, S split, Delete, D duplicate, M mute, ←/→ 10 ms (Shift 1 ms), ↑/↓ choose a region, `[` and `]` trim to the playhead, Ctrl+Z and Ctrl+Shift+Z, + and − zoom, F fit, Esc choose nothing.

**Stems page (the tray).** The Stems step (slice 4), `client/src/features/stems/`, on the stems API (`docs/specs/stems.md`).
- Paper: like the Record page, a `surface` page (`max-w-4xl`), with "Your splits" under it.
- Context line, Data type in `ink-faint`: "3 splits · newest 4 min ago · 1 running", or "Optional · split a song or one of your takes".
- Heading, Display type, `lang="ur-Latn"`: the pure `stemsHeading` in `client/src/features/stems/lib/stems.ts`, first match wins: a split is queued or running → "Stems ban rahe hain."; a split is open → "Har awaaz alag suno."; otherwise "Gaana chaar hisson mein todo.".
- The rights note (`STEM_RIGHTS_NOTE`) under the heading, and again under the open split.
- Start: two cards side by side (stacked on a phone). "Split a song": a drop zone and "Choose a song", with the limits in Data type ("WAV, MP3, FLAC, M4A, OGG or WebM · up to 120 MB and 6 minutes"); a file of another type or over 120 MB is refused before it uploads; the button shows the upload's real percentage while it sends. "Split one of my takes": a picker of the song's ready takes ("Take 3 · Main") and "Split this take". Both are disabled while a split runs ("One split runs at a time…").
- Progress: one card per queued or running split: its title, the stages "Waiting for the splitter · Separating the four stems · Studying the flow" (queued; running without stems; running with stems stored), the time so far, and a full-width pulsing bar. No percentage: Demucs reports none. When a split started on this page is ready, a status line offers "Open the stems".
- Open split (one at a time, held by the shell's session, so it stays open across steps): title, source ("Uploaded song" or "Take 3 of this song"), length; one row per stem (Vocals, Drums, Bass, Other) with its waveform from the peaks file (a click seeks), M and S (the same state as its timeline lane) and a volume slider (0 to 150%); then the actions. Opening a split quiets the lanes that would play over it, shown as pressed M buttons the artist can undo: a split of one of this song's takes sits where the take sits and mutes that take's lane; any other split (an upload, another song's take) starts at 0 s and mutes the beat and the take lanes. Closing it gives those lanes back. The shell's transport plays it, also on a song without a beat.
- Actions: "Instrumental → beat library" (`POST /stem-splits/{id}/beat`, then the job; afterwards "Open the beat" with the beat's processing state); "Clean my take" (take splits only; `POST …/cleaned-take`, then "Open the cleaned take"; the original stays); "Study the flow" (shows Tempo "92.0 BPM, from the drums", Density "2.5 syllables a beat (61 in all)", Pocket "12 ms ahead of the beat", Tightness "syllables land within 18 ms of that pocket"; a failed study says so); Delete (a confirm; beats and takes made from it stay). An action already done is disabled.
- Your splits: every split of the artist, newest first: title, source, status ("4 stems · 0:08", "Splitting", or the failure in words), "Open stems" for a ready one, and a delete icon. A running split's delete answers "still running" (409 `split_in_progress`).
- Errors in words (the pure `requestMessage`): `stems_unavailable` "Splitting is switched off on this server for now. Your past splits still play."; `audio_too_long`; `split_in_progress`; `split_limit_reached`; plus a failed split's `failure_code` and a failed job's code (`duplicate_beat`).
- The rail's Stems step counts only splits of this song's takes (an upload has no song); an upload split shows on this page.

**Mix page (Console).** The Mix step (slice 5), `client/src/features/mix/`, on the mix API (`docs/specs/mix.md`). The page plays the live mix on the shell's transport (one player: the bar's play, the page's 56px round `ink` play and Space); the rendered before and after is a second player inside Final render, and the two never sound at once.
- Paper: a `surface` page (`max-w-6xl`) holding the heading, the Player (play, the large Original / Mixed switch with "Playing: Mixed" beside it, Match loudness, the spectrum, the beat and take lanes, "Not heard live: …"), the Enhance and Mix tabs, the selected track's panel (preset, macros, "Leave out of the render", Re-run auto, Remove), the effects rack, My presets and the whole-song effects, then Final render (Preview, Master, Compare mix and master, "Preview after every change", a progress bar with the named stage, before and after).
- Context line, Data type in `ink-faint`: "2 vocal tracks · Trap · mixed at −14.2 LUFS" (the pure `mixContextLine` in `lib/mix-page.ts`; "not rendered yet" before the first full mix; "No mix yet" before the mix exists).
- Heading, Display type, `lang="ur-Latn"`: "Awaaz ko beat mein bithao.".
- No mix yet: "Mix this song", which the Next button's row 5a runs too, disabled as "Creating the mix…" while the create runs. While a take is still being analysed the line says so, and the page's button still mixes with the preset's own settings (Next waits). With no beat and no takes: "Record a take first" with Go to Record.
- Console (900 px and up): a band 340px high by default (240px up to the window less 260px; its top edge drags, `shared/ui/resizable-panel.tsx`, and the faders grow with it) with the Original / Mixed switch in its header, that slides up between the page and the timeline dock (a portal into the frame's console mount, `shared/studio/console-slot.ts`), with "Hide the console" in its header and a Console button on the page to bring it back. One strip per channel, from the pure `consoleStrips` (`lib/console-strips.ts`): Beat (when the mix has a beat), each vocal track by role (Main, Double, Ad-lib; "Main 1", "Main 2" when a role has two), then the open split's stems. Two tracks of one role share that role's lane: their source line says so ("Take 3 · Main lane"), their M and S read "Mute the Main lane", and each track keeps its own meter and fader. A strip has its name and source, one effect chip (the first stage that is on, past Input level) and a "+N" chip that open the effects rack at that stage's card, a live meter beside a vertical fader, the fader text ("Auto −7.3 dB · Trim +1.0 dB", "Trim 0.0 dB · auto level"), pan (vocal tracks) and M and S. The fader writes the mix (`gain_trim_db` of the track or the beat, debounced PATCH as before) and is heard at once in the live mix; a stem's fader is its lane volume (0 to 150%). M and S are the lanes' one mute/solo state: they silence what plays on the transport and in live sound (`monitoredMix`), and a Mix-tab preview renders the soloed lanes (`previewSolo`); the render-time mute is the track panel's "Leave out of the render" switch.
- Meters: each strip listens to its own post-fader output in the live mix, on the side being heard, and the master meter to the whole output (an open stem's to the transport, through the session's `meterTap`): sample peak in dBFS from −60 to 0, jumping up and falling at 24 dB/s (`lib/meter.ts`), painted per animation frame without re-rendering; `role="meter"` with the level in `aria-valuenow`. They rest at the floor while the transport is stopped.
- Master section (the console's right end): the master meter, the last full mix's loudness ("Mix −14.2 LUFS", or "Not rendered yet"), Render mix, and the render's stage and percentage ("Mix rendered. Before and after are ready." when done). Render mix renders the whole song before (bypass) and after (processed); the pair loads into Playback's before and after, and the processed render is the mix the song keeps (the rail's Mix step turns done).
- Phone (below 900 px): the Console button opens a bottom sheet with a Strip picker (every strip, then Master) and the one picked strip.

**Release page (Master).** The Release step (slice 6), `/songs/:id/release`, `client/src/features/mix/routes/release-page.tsx`, on the mix API (`docs/specs/mix.md` §3 → Release). It plays on its own player (see Transport bar): the master is one rendered file, and its compare with the mix is the loudness-matched A/B of FR-MIX-16, so the shell's transport stops on arrival and Space plays or pauses the master.
- Paper: a `surface` page (`max-w-5xl`).
- Context line, Data type in `ink-faint`: "Mixed at −19.8 LUFS · mastered for Streaming · finished" (the pure `releaseContextLine` in `lib/release.ts`; "Not mixed yet", "not mastered yet").
- Heading, Display type, `lang="ur-Latn"`: "Sun lo, phir bhej do.".
- No mix yet: "Mix the song first" with Go to Mix.
- Listen: a 56px round `ink` play button, "The master" (or "The mix, before mastering"), position / length and the target, the master's waveform (120px, a click seeks), then the A/B toggle Mix · Master with Match loudness and the level-match readout. Before the first master: "Nothing to hear yet…".
- Master: the loudness targets as radio cards (Streaming, Apple Music, Loud, Club with their LUFS and a line in words; Custom only when the mix uses it), a change PATCHes `master.target`; "Master the song" ("Master again" once one exists) requests a WAV master; its job shows as steps (Waiting · Cleaning vocals · Mixing · Mastering) with the render's percentage, and a failed one shows its detail and Try again. The page plays, measures and exports the master made with the current settings; without one it shows the newest for the chosen target, else the newest, with "The target changed since this master". Going back to a target mastered before brings its master straight back. Then Loudness: achieved LUFS against the target, true peak against the ceiling, the mix's loudness before mastering, and the verdict in words (`masterLoudnessWords`: "On target: −14.1 LUFS against −14.0 LUFS." within 0.5 LU, otherwise how many LU quieter or louder and why), and the peak in words.
- Share: the summary card (title; artist, BPM, key, length, loudness, each only when known) and "Copy the summary" (one line for a caption).
- Finish: "Mark as finished" (saves the Finished version, as the status menu does), or "This song is finished." with a link to its versions.
- Export: WAV 24-bit and MP3 320 kbps rows, each with its file name ("Record me (Master).wav"): "Download WAV" when a ready master of that format still matches the settings, "Make the MP3" to render one, or the render's stage while it runs; a line says the tags (title, and the artist name from the profile, or a link to add one); "All masters" opens the master history (keep, download, restore, delete).
- Phone: one column; the summary and finish cards follow the Master card.

**Keyboard map (studio).** Single keys never fire while typing in a field, the editor or a dialog, and obey the shortcuts toggle; Ctrl/Cmd combinations work while typing.

| Key | Does |
|---|---|
| 1 to 6, Ctrl/Cmd+1 to 6 | Beat, Write, Record, Stems, Mix, Release |
| N | run the Next action |
| T | open or close the timeline |
| L | loop the section under the playhead, or stop looping |
| R | on Record: record, or stop the take |
| P | on Record: open or close the pro controls |
| Space | play or pause the shell transport; stop the take while the booth records (pages with their own player keep their own Space) |
| B | open the brief |
| ? | all shortcuts |
| Ctrl/Cmd+S, Ctrl/Cmd+Shift+S, Ctrl/Cmd+\, Ctrl/Cmd+Alt+K/F/R | as before (save, named version, side panel, co-writer, flow, rhymes) |

Idea has no number key: it is the brief, on B.

**Phone.** Below 900px the rail is one button, "3/7 Write · 12 of 16 bars ⌄", over seven 4px segments (filled done, half partial, ringed current), with the Next button (short label, no key hint) beside it. The button opens a bottom sheet listing the six steps with their dots and status lines; picking one goes there and closes the sheet. The timeline is a bottom sheet from the transport bar's timeline button. Only one sheet is open at a time.

**Tokens and type.** No new tokens. Surfaces `page` (rail, top bar), `surface` (current step, transport bar, dock), `raised` (hover); `line` for borders and connectors; `control` for empty dots; `ink`, `ink-soft`, `ink-faint` for text and dots; `kashi` for the Next button (the one main action on screen). Type: Title for the song name, UI for step names and buttons, Data (`tnum`, 85% width) for step numbers, status lines, the clock, bars and BPM, Label for lane names. Sizes: top bar 56px (52 phone), rail 52px (58 phone), transport 60px, dock 300px default, lane 50px, lane header 164px (96 phone), 30px per bar at the default zoom (24 phone).

**What replaces what.**

| Today | Studio v2 |
|---|---|
| Studio bar tabs Write · Record · Mix · History, and the phone bottom tab bar | the progress rail (desktop) and the compact rail with its steps sheet (phone); History becomes a top-bar link |
| Ctrl/Cmd+1 to 4 (Write, Record, Mix, History) | 1 to 6 and Ctrl/Cmd+1 to 6 (Beat, Write, Record, Stems, Mix, Release) |
| The compact app rail beside the studio | hidden in a song; the back link and wordmark go home |
| No studio-wide transport; each page has its own | the shell's transport bar; pages move onto it slice by slice |
| The Record tab's lanes | the timeline dock, on every step |
| Dashboard `next_step` only on the home page | the Next button, from the same evidence plus the live draft |

**Migration slices.** All seven have landed. Each slice kept every existing feature reachable and landed with its unit tests, API journeys and browser journeys green.

1. **Shell** (this slice): the top bar, the progress rail with real statuses, the Next button and its decision table, the step routes (`/stems` as a placeholder page), the transport bar on the shell's transport, the timeline dock (open, close, resize, `T`, ruler, sections, the Beat lane and take lanes from real takes), the phone rail, steps sheet and timeline sheet. Existing pages render inside the shell unchanged.
2. **Write**: the paper page and the Roman Urdu heading, the margin co-writer (notes pinned to bars instead of the side panel), the writer-loop card's place on the page, the flow strip under the heading, bar numbers that move the playhead and the current line highlighted while playing.
3. **Record (Booth)**: the booth (teleprompter following the playhead, count-in, live REC, lane picker), recording onto the shell's transport, a take growing live on its lane, take lanes that play through the transport with mute and solo, open and star takes, loop on the transport bar, the record screen's own player retired (the take pages keep theirs: see Transport bar).
4. **Stems**: the stems tray on the stems API (split a song or a take, progress, the four stems with mute and solo, "use as beat", "clean my take"), stem lanes on the timeline, the Stems step's live status.
5. **Mix (Console)**: the console sliding up above the dock, strips sharing one mute/solo state with the lanes and the stems tray, live meters on the shell's transport, Mix playing on the shell's transport (before and after and live sound stay on the page, one player at a time), row 5b running the render.
6. **Release (Master)**: `/release` with the master listening page ("Sun lo, phir bhej do."), export and share, row 6b running the master, the Release step leaving the Mix page, its status from the song's masters (Mastering while one renders).
7. **Polish and journeys** (done): the empty, loading and error states of each step reviewed at 1440 and 390 in both themes (each step keeps its heading while it loads or fails; Release before a mix asks for one), axe on every step (E2E-UI-16), the full idea-to-master browser journey on the new shell (E2E-STUDIO-01), and the chrome-less studio frame retired (`SongStudio` always draws the Studio v2 chrome; the bare frame shows only while a song opens or fails).

## Accessibility floor

- WCAG 2.2 AA in both themes: the contrast values above, focus visible on every control (2px `ink` ring, 2px offset), target size 24px minimum and 44px on touch.
- Every action works from the keyboard; the studio shortcuts are listed under "?" and never fire while typing in a field (except Ctrl/Cmd combinations).
- Rhyme families are never colour alone (letters, tooltips); timing is never colour alone (position); status is never colour alone (icon and words).
- Live regions: autosave state (polite), job done or failed (polite, once), co-writer replies (polite, on completion), recording started and stopped (assertive).
- Dialogs trap focus, close on Escape and return focus. Sheets on phone too.
- Audio never autoplays; nothing plays until the artist presses play.

## Open questions

- **App UI language.** Recommended: English for controls, labels and errors (studio words are English, and so are the specs), with the landing site in Roman Urdu. The alternative is a Roman Urdu UI throughout. Waqar decides.
