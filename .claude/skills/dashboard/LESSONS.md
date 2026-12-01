# Dashboard: lessons

- **L-DASH-01** Every song mutation, from the studio or from a card, invalidates the `dashboard` root as well as `songs`. *Prevents:* stale counts, progress and continue cards after the artist comes back from the studio. *Test:* E2E-DASH-03
- **L-DASH-02** Every aggregation's first stage is `$match { owner_id, deleted_at: null }`. *Prevents:* another artist's totals leaking in, and a full collection scan per request. *Test:* J-DASH-02
- **L-DASH-03** Library pages are joined with duplicates removed by id. *Prevents:* a song edited during paging appearing twice, because sorting by recent activity moves it between pages. *Test:* unit `home-filters`
- **L-DASH-04** Progress is read from the song, never recomputed in the client. *Prevents:* the home card and the studio showing different percentages after one side changes the formula. *Test:* J-DASH-03
- **L-DASH-05** The search text is in the list query key and the old results use `placeholderData: keepPreviousData`. *Prevents:* a slow answer for "dil" replacing the results for "dilbar", and the list flashing empty while typing. *Test:* E2E-DASH-02
- **L-DASH-06** Activity sources are each asked for at most 10 items and merged by `(at, id)`; nothing is fetched unbounded and sliced later. *Prevents:* the home page slowing down as an artist's history grows. *Test:* J-DASH-05
- **L-DASH-07** URL filters are parsed with Zod and invalid values fall back to defaults with a `replace` navigation. *Prevents:* a hand-edited or old link (`?sort=popular`) sending a 400 and blanking the library. *Test:* MISSING (unit `parse-filters`)
- **L-DASH-08** Activity items whose song title is missing are dropped. *Prevents:* "undefined" titles and dead links for songs being purged. *Test:* J-DASH-05
- **L-DASH-09** The search debounce effect depends only on the typed text and the URL search params, never on a freshly parsed filters object. *Prevents:* every re-render restarting the 250 ms wait so the URL never updates. *Test:* E2E-DASH-02
- **L-DASH-10** Journeys that order songs by activity advance the fake clock between writes. *Prevents:* equal timestamps falling back to id order and a "continue" test passing or failing by chance. *Test:* J-DASH-04
