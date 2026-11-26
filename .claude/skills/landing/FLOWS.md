# Landing: visitor journeys

Each journey runs in Playwright (`landing/e2e/`) against a production build with `NEXT_PUBLIC_APP_URL` set, unless marked unit. "Lands on" means the browser's URL after submit, checked exactly.

- **J-LAND-01 Write and hand off.** Open `/` at 390 and 1440 → the hero fills the first screen and section 2's headline is not visible → focus the bar box (the examples stop and it empties) → type "Gira tha jab, koi na bana mera yaar" and Enter and "Aaj wohi log kehte, bhai tu toh hai star" → "yaar" and "star" carry the same rhyme mark and each line shows a syllable count → press "Bars save karo" → lands on `<app>/sign-up?service=write&bars=<the two lines joined by \n>`.
- **J-LAND-02 Without JavaScript.** JavaScript disabled → every section's headline and line is visible → the hero shows the first example with its marks → type two bars and submit → lands on `<app>/sign-up?service=write&bars=…`.
- **J-LAND-03 Record tab keeps the bars.** Type two bars in Write → switch to Record with the arrow keys (focus moves, ARIA tabs) → set BPM to 92, or tap "Tap" four times → each bar shows its syllables per beat → switch back to Write: the bars are still there → back to Record, press "Record karo" → lands on `<app>/sign-up?service=record&bpm=92&bars=…`.
- **J-LAND-04 Mix tab and before/after.** Open the Mix tab → nothing plays on its own → press play, then switch "Pehle / Baad" → playback continues from the same position → press "Mix karo" → lands on `<app>/sign-up?service=mix`.
- **J-LAND-05 Suggestion accept.** Scroll to the co-writer section → press Accept on the card → bar 3 shows the proposal and its marks are recomputed; nothing is sent over the network.
- **J-LAND-06 Delivery play.** Scroll to the Record section → press play → the take plays and the playhead moves across the map; pressing pause stops both.
- **J-LAND-07 Closing hand-off.** Scroll to "Agla bar tumhara." → type a bar → "Bars save karo" → lands on `<app>/sign-up?service=write&bars=…`.
- **J-LAND-08 Nav.** "Studio kholo" lands on `<app>/sign-up`; "Log in" lands on `<app>/sign-in`; Write, Record and Mix scroll to their sections with the nav height constant before and after scroll.
- **J-LAND-09 Theme.** Device in dark → the page renders dark with no light flash → switch to light → reload → still light → clear storage → follows the device again.
- **J-LAND-10 Reduced motion.** `prefers-reduced-motion: reduce` → no element changes opacity or transform after load → the hero shows the first example fully typed with its marks → every demo shows its final state.
- **J-LAND-11 Phone.** At 360 and 390 → no sideways scroll on a full scroll → open the menu: the page is inert and scroll is locked → Escape closes it and focus returns to the menu button → widening to 1024 closes it.
- **J-LAND-12 Bars limit.** Paste 6 lines and 600 characters → the box keeps 4 bars and 400 characters and says so → the submitted `bars` respects both limits.
- **J-LAND-13 Engine truth (unit).** Every hero example, the headline and the "Wohi Log" verse run through `@barz/shared`; the families match the spec's expected results.
- **J-LAND-14 App URL required (unit).** Building `app-links` without `NEXT_PUBLIC_APP_URL` throws; with it, every hand-off URL matches the spec's table.
