---
status: accepted
date: 2026-11-26
---
# Landing site as a separate Next.js app

## Context and problem

BARZ AI needs a public front door that sells the product, built with Waqar's landing-page design kit, which assumes Next.js, Tailwind v4 and GSAP.

## Decision outcome

`landing/` is its own Next.js app in the monorepo, deployed separately. It never imports from `client/`; its buttons link to the app's sign-up through a required `NEXT_PUBLIC_APP_URL`.

### Consequences

- Good: follows the kit as written; the product app stays a plain Vite SPA.
- Bad: two front-end builds and two deploy targets.
