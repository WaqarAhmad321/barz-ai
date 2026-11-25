"use client";

/*
 * Sticky nav: transparent at the top, frosted once the page scrolls, constant height (RULES K1).
 * Stack: Next.js App Router, React 19, Tailwind v4 with the tokens from theme-tokens.css.
 *
 * Why it is built this way:
 * - A 1px-wide sentinel at the top of the page plus an IntersectionObserver tells us "scrolled"
 *   without a scroll listener.
 * - The frosted fill is its own absolutely positioned layer. A backdrop-filter (or transform) on the
 *   header itself would become the containing block for position:fixed children, trapping dropdown
 *   dims and the phone menu inside the header (GOTCHAS).
 * - The bar's height never changes, so nothing below it jumps. Only colour, border and blur fade.
 * - The header is sticky in normal flow, so the hero sizes itself below it:
 *     <section className={HERO_MIN_HEIGHT}> ... </section>
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

/* Nav heights: 64px on phones, 84px plus a 1px hairline from md. Keep HERO_MIN_HEIGHT in step. */
export const HERO_MIN_HEIGHT = "min-h-[calc(100svh-64px)] md:min-h-[calc(100svh-85px)]";

function useScrolledPastTop() {
  const sentinel = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { sentinel, scrolled };
}

type StickyNavProps = {
  logo: ReactNode;
  links: ReactNode;
  actions: ReactNode;
};

export function StickyNav({ logo, links, actions }: StickyNavProps) {
  const { sentinel, scrolled } = useScrolledPastTop();

  return (
    <>
      <div ref={sentinel} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 h-2 w-px" />
      <header className="sticky top-0 z-40">
        <div
          aria-hidden="true"
          className={`absolute inset-0 -z-10 border-b transition-[background-color,border-color,backdrop-filter] duration-300 ease-out ${
            scrolled ? "border-line bg-page/80 backdrop-blur-xl backdrop-saturate-150" : "border-transparent"
          }`}
        />
        <nav aria-label="Main" className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between px-5 md:h-[84px] md:px-10 xl:px-0">
          {logo}
          <div className="hidden items-center gap-8 lg:flex">{links}</div>
          <div className="flex items-center gap-2 lg:gap-4">{actions}</div>
        </nav>
        {/* At the top, a content-width hairline; after scroll the frosted layer's full-width border replaces it. */}
        <div className={`mx-auto hidden h-px max-w-[1200px] bg-line/60 transition-opacity duration-300 md:block ${scrolled ? "opacity-0" : ""}`} />
      </header>
    </>
  );
}

/*
 * Usage in app/page.tsx:
 *
 *   <StickyNav
 *     logo={<a href="/" aria-label="Home" className="inline-flex min-h-11 items-center"><Logo /></a>}
 *     links={<><a href={appLink("/plan/")} className="inline-flex min-h-11 items-center text-ink-soft hover:text-ink">Plan</a></>}
 *     actions={<><ThemeSwitch /><a href={appLink("/login/")} className="hidden min-h-11 items-center lg:inline-flex">Log in</a><PhoneMenu /></>}
 *   />
 *   <main className="overflow-x-clip">
 *     <section className={`relative isolate flex flex-col justify-center ${HERO_MIN_HEIGHT}`}>...</section>
 *   </main>
 *
 * Phone menu (not included, RULES K9): a fixed sheet under the header that unfolds with
 * clip-path (380ms, cubic-bezier(.32,.72,0,1)) and closes faster (200ms); it makes <main> and
 * <footer> inert, locks overflow on <html>, closes on Escape and when the viewport widens, and
 * returns focus to its button.
 */
