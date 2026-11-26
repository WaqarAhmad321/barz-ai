import { afterEach, describe, expect, it, vi } from "vitest";
import themeInitSource from "../../../public/theme-init.js?raw";
import { applyResolvedTheme, resolveTheme, THEME_STORAGE_KEY } from "./theme";

function prefersDark(matches: boolean): void {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const list = new EventTarget();
    return Object.assign(list, {
      matches,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
    });
  });
}

function runThemeInit(): void {
  const script = document.createElement("script");
  script.textContent = themeInitSource;
  document.head.append(script);
  script.remove();
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.className = "";
  delete document.documentElement.dataset.theme;
});

describe("theme-init.js", () => {
  it("starts dark when nothing is stored", () => {
    prefersDark(false);
    runThemeInit();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("applies a stored light choice before the app loads", () => {
    prefersDark(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    runThemeInit();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows the device for System", () => {
    prefersDark(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, "system");
    runThemeInit();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("falls back to dark for a garbage value or blocked storage", () => {
    prefersDark(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, "neon");
    runThemeInit();
    expect(document.documentElement.dataset.theme).toBe("dark");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    runThemeInit();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("theme resolution", () => {
  it("resolves System from the device and keeps explicit choices", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("sets the class, data-theme and colour scheme together", () => {
    applyResolvedTheme(document.documentElement, "light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    applyResolvedTheme(document.documentElement, "dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });
});
