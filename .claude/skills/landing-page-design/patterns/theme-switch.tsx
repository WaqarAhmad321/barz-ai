"use client";

/*
 * Light/dark switch. Stack: Next.js App Router, React 19, Tailwind v4 with the `light:` variant
 * from theme-tokens.css. Pairs with theme-script.ts.
 *
 * When: put it in the nav, before the log-in link (RULES L2).
 * Why:
 * - It follows the device until the visitor chooses, then remembers the choice.
 * - The icon swaps through CSS (`light:hidden`), so server and client render the same markup and
 *   there is no hydration mismatch or icon flash.
 * - Storage can be blocked (private modes); the switch then lasts for this page only.
 */
import { THEME_STORAGE_KEY, type Theme } from "./theme-script";

function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Blocked storage: the choice applies to this page view only.
  }
}

export function ThemeSwitch() {
  const toggle = () => {
    const next: Theme = currentTheme() === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    saveTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark"
      className="grid size-11 place-items-center rounded-full text-ink-soft transition-colors hover:text-ink"
    >
      <SunIcon className="size-5 light:hidden" />
      <MoonIcon className="hidden size-5 light:block" />
    </button>
  );
}

function SunIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
    </svg>
  );
}
