"use client";

import { useEffect, useRef, useState } from "react";
import { nav } from "@/content/home";
import { appLinks } from "@/lib/app-links";
import { whatsappLink } from "@/lib/whatsapp";
import { ThemeSwitch } from "./theme-switch";
import { Wordmark } from "./wordmark";

const DESKTOP_NAV_QUERY = "(min-width: 48rem)";
const MENU_INERT_SELECTOR = "[data-menu-inert]";

function useScrolledPastTop() {
  const sentinel = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const element = sentinel.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      setScrolled(entry ? !entry.isIntersecting : false);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  return { sentinel, scrolled };
}

function setPageInert(inert: boolean) {
  for (const element of document.querySelectorAll<HTMLElement>(MENU_INERT_SELECTOR)) {
    element.inert = inert;
  }
  document.documentElement.classList.toggle("menu-open", inert);
}

interface NavSection {
  id: string;
  label: string;
}

export function SiteNav({ sections }: { sections: readonly NavSection[] }) {
  const { sentinel, scrolled } = useScrolledPastTop();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    setPageInert(true);
    menu.current?.querySelector("a")?.focus();

    const closeAndReturnFocus = () => {
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAndReturnFocus();
    };
    const desktop = window.matchMedia(DESKTOP_NAV_QUERY);
    const onWiden = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", onWiden);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", onWiden);
      setPageInert(false);
    };
  }, [menuOpen]);

  const closeMenu = () => {
    setMenuOpen(false);
  };

  return (
    <>
      <div
        ref={sentinel}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-2 w-px"
      />
      <header className="sticky top-0 z-40">
        <div
          aria-hidden="true"
          className={`absolute inset-0 -z-10 border-b transition-[background-color,border-color] duration-300 ease-out ${
            scrolled || menuOpen ? "frosted border-line" : "border-transparent"
          }`}
        />
        <nav
          aria-label={nav.label}
          className="relative mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between px-5 md:h-[72px] md:px-10 xl:px-[120px]"
        >
          <a
            href="#top"
            aria-label={nav.home}
            className="-mx-2 inline-flex min-h-11 items-center rounded-lg px-2 text-ink"
          >
            <Wordmark className="h-[22px] w-auto md:h-6" />
          </a>
          <div className="hidden items-center gap-2 md:flex">
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="ui inline-flex min-h-11 items-center rounded-full px-4 text-ink-soft transition-colors duration-150 hover:text-ink"
              >
                {section.label}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-1 md:gap-3">
            <ThemeSwitch />
            {whatsappLink ? (
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener"
                className="ui hidden min-h-11 items-center rounded-full px-3 text-ink-soft transition-colors duration-150 hover:text-ink md:inline-flex"
              >
                {nav.whatsapp}
              </a>
            ) : null}
            <a
              href={appLinks.signIn}
              className="ui hidden min-h-11 items-center rounded-full px-3 text-ink-soft transition-colors duration-150 hover:text-ink md:inline-flex"
            >
              {nav.logIn}
            </a>
            <a
              href={appLinks.signUp}
              className="ui hidden h-11 items-center rounded-full border border-control px-5 text-ink transition-colors duration-150 hover:border-ink md:inline-flex"
            >
              {nav.studio}
            </a>
            <button
              ref={menuButton}
              type="button"
              aria-expanded={menuOpen}
              aria-controls="phone-menu"
              aria-label={menuOpen ? nav.menuClose : nav.menuOpen}
              onClick={() => {
                setMenuOpen((open) => !open);
              }}
              className="grid size-11 place-items-center rounded-full text-ink md:hidden"
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
          <div
            aria-hidden="true"
            className={`absolute inset-x-5 bottom-0 h-px bg-line transition-opacity duration-300 md:inset-x-10 xl:inset-x-[120px] ${
              scrolled || menuOpen ? "opacity-0" : ""
            }`}
          />
        </nav>
        <div
          ref={menu}
          id="phone-menu"
          data-open={menuOpen ? "" : undefined}
          className="phone-menu fixed inset-x-0 top-16 bottom-0 bg-page md:hidden"
        >
          <nav aria-label={nav.menuTitle} className="flex flex-col gap-1 px-5 pt-6 pb-10">
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                onClick={closeMenu}
                className="display-section flex min-h-14 items-center text-ink"
              >
                {section.label}
              </a>
            ))}
            <div
              className={`flex flex-col gap-3 ${sections.length > 0 ? "mt-6 border-t border-line pt-6" : ""}`}
            >
              <a
                href={appLinks.signUp}
                className="ui flex h-12 items-center justify-center rounded-full border border-control px-5 text-ink"
              >
                {nav.studio}
              </a>
              <a
                href={appLinks.signIn}
                className="ui flex min-h-12 items-center justify-center rounded-full px-5 text-ink-soft"
              >
                {nav.logIn}
              </a>
              {whatsappLink ? (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener"
                  className="ui flex min-h-12 items-center justify-center rounded-full px-5 text-ink-soft"
                >
                  {nav.whatsapp}
                </a>
              ) : null}
            </div>
          </nav>
        </div>
      </header>
    </>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      aria-hidden="true"
      className="size-6"
    >
      {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h16" />}
    </svg>
  );
}
