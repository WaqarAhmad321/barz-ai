import { useSyncExternalStore } from "react";
import { z } from "zod";
import { createDevicePreference, usePreference } from "@/shared/preferences/device-preference";

export const THEME_STORAGE_KEY = "barz:theme";
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

export const themeChoice = z.enum(["dark", "light", "system"]);
export type ThemeChoice = z.infer<typeof themeChoice>;
export type ResolvedTheme = "dark" | "light";

export const themePreference = createDevicePreference(THEME_STORAGE_KEY, themeChoice, "dark");

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ResolvedTheme {
  if (choice === "system") {
    return prefersDark ? "dark" : "light";
  }
  return choice;
}

export function applyResolvedTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

export function syncThemeColor(doc: Document): void {
  const pageColor = getComputedStyle(doc.documentElement).getPropertyValue("--page").trim();
  if (pageColor === "") {
    return;
  }
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta === null) {
    meta = doc.createElement("meta");
    meta.name = "theme-color";
    doc.head.append(meta);
  }
  meta.content = pageColor;
}

function darkSchemeQuery(): MediaQueryList {
  return window.matchMedia(DARK_SCHEME_QUERY);
}

function subscribeToDeviceScheme(listener: () => void): () => void {
  const query = darkSchemeQuery();
  query.addEventListener("change", listener);
  return () => {
    query.removeEventListener("change", listener);
  };
}

function prefersDarkScheme(): boolean {
  return darkSchemeQuery().matches;
}

export function currentResolvedTheme(): ResolvedTheme {
  return resolveTheme(themePreference.get(), prefersDarkScheme());
}

export function startThemeSync(doc: Document): () => void {
  const apply = () => {
    applyResolvedTheme(doc.documentElement, currentResolvedTheme());
    syncThemeColor(doc);
  };
  apply();
  const stopPreference = themePreference.subscribe(apply);
  const stopScheme = subscribeToDeviceScheme(apply);
  return () => {
    stopPreference();
    stopScheme();
  };
}

export function useThemeChoice(): ThemeChoice {
  return usePreference(themePreference);
}

export function setThemeChoice(choice: ThemeChoice): void {
  themePreference.set(choice);
}

export function useResolvedTheme(): ResolvedTheme {
  const choice = useThemeChoice();
  const prefersDark = useSyncExternalStore(
    subscribeToDeviceScheme,
    prefersDarkScheme,
    prefersDarkScheme,
  );
  return resolveTheme(choice, prefersDark);
}
