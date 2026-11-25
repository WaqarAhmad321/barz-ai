# Technical gotchas

Each of these cost real time on a Next.js 16 + Tailwind v4 + GSAP landing page. Symptom, cause, fix.

## Tailwind CSS v4

**Arbitrary values with `color-mix()` silently produce no CSS.**
A class like `bg-[radial-gradient(...color-mix(in_srgb,var(--sky)_18%,transparent)...)]` builds
without an error and does nothing. Fix: put the value in an `@utility` in your CSS and use that
class (see `hero-sky` in `patterns/theme-tokens.css`).

**Dark islands do not switch to dark colours.**
`light-dark()` tokens are transpiled by Lightning CSS into variables resolved once at `:root`. An
element with `color-scheme: dark` inside a light page still gets the light values. Fix: declare the
raw palette variables on `:root, .scheme-dark, .scheme-light` together, and map `@theme inline` to
those variables. Each island then re-resolves the palette (see `patterns/theme-tokens.css`).

**Turbopack dev CSS goes stale.**
After adding new utilities or new CSS files, the dev server can keep serving old CSS. Fix: stop the
server, delete `.next/dev` (or `.next`), restart. Always confirm visual fixes against a production
build (`next build && next start`).

## CSS and browsers

**Menus and overlays inside a frosted header are positioned wrong.**
`backdrop-filter` (and `transform`, `filter`) on an element makes it the containing block for
`position: fixed` descendants. A fixed dropdown dim or phone menu inside the header gets trapped
inside it. Fix: put the frosted fill on its own absolutely positioned layer inside the header, and
keep the header itself free of those properties (see `patterns/sticky-nav.tsx`).

**Glows on SVG lines do not show in Safari.**
Safari ignores CSS `filter` on SVG child elements (`<path>`, `<g>`). Fix: put the filter on the
`<svg>` element.

**The hero does not fill the screen, or fills it plus the nav.**
With a sticky header in normal flow, the hero needs `min-h-[calc(100svh-<nav height>px)]`, one value
per breakpoint if the nav height changes (e.g. 64px phones, 85px from `md` with a 1px rule). Use
`svh`, not `vh`, so phone browser toolbars do not push content down.

**Scroll lock on the phone menu does not work on iOS.**
iOS Safari ignores `overflow: hidden` on `<body>`. Lock `<html>` instead.

## Images

**A replaced photo still shows the old version.**
Next.js image optimisation, the Vercel CDN and the browser all cache by URL. Fix: give the new
photo a new filename.

**Photos look soft in tall cards.**
A landscape source cropped into a 9:16 card is upscaled. Fix: source at least 3x the display size
and pre-crop to the card's aspect ratio before adding it.

## Next.js 16 and React

**Prerender fails with `cacheComponents` on.**
`new Date()` (or `Date.now()`) during render in a client component breaks prerendering. Fix: compute
dates in effects or event handlers, or pass them in.

**The purity lint flags `Date.now()` in a handler.**
Use `event.timeStamp` for "how long since" checks in event handlers.

**A string exported from a `"use client"` file is not a string on the server.**
Server components that import from a client module get client references, not values. Fix: keep
constants such as the theme script in a file without the directive (see `patterns/theme-script.ts`).

**Hydration warning on `<html>`.**
The head script sets `data-theme` before React hydrates. Add `suppressHydrationWarning` to `<html>`.

## GSAP

**Content disappears when JavaScript fails.**
Animating with CSS `opacity: 0` as the start state hides content for anyone whose script fails. Fix:
leave content visible in CSS and use `gsap.from()` inside `matchMedia`, so only a running script
adds the "before" state.

**Animations replay or double up in development.**
React Strict Mode mounts effects twice. Use `useGSAP` with a `scope` and revert the `matchMedia`
in its cleanup.

**Warnings about missing targets.**
When the desktop and phone versions of a section share one timeline, some selectors match nothing
at a given width. `gsap.config({ nullTargetWarn: false })` silences that on purpose.

## Testing

**Screenshots show half-animated sections.**
Scroll triggers fire only when scrolled to. Scroll the whole page in steps before taking section
screenshots (the test script does this).

**An overflow check at phone width reports 0 when the page does overflow.**
In mobile emulation the browser zooms out to fit wide content, so `window.innerWidth` grows with
it. Compare `scrollWidth` with `document.documentElement.clientWidth` (the layout viewport).

**A dev-server check passed but production looks different.**
Dev CSS can be stale and dev skips optimisations. Run the test script against a production build.
