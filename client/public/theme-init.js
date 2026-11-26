/* global document, window */
(function applyInitialTheme() {
  const THEME_KEY = "barz:theme";
  const LYRIC_SIZE_KEY = "barz:lyric-size";
  const THEME_CHOICES = ["dark", "light", "system"];
  const LYRIC_SIZES = ["s", "m", "l"];

  function readChoice(key, allowed, fallback) {
    try {
      const stored = window.localStorage.getItem(key);
      return allowed.includes(stored) ? stored : fallback;
    } catch {
      return fallback;
    }
  }

  const choice = readChoice(THEME_KEY, THEME_CHOICES, "dark");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = choice === "system" ? (prefersDark ? "dark" : "light") : choice;
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.dataset.lyricSize = readChoice(LYRIC_SIZE_KEY, LYRIC_SIZES, "m");
})();
