import { z } from "zod";
import { createDevicePreference } from "./device-preference";

export const shortcutsSetting = z.enum(["on", "off"]);
export type ShortcutsSetting = z.infer<typeof shortcutsSetting>;

export const lyricSize = z.enum(["s", "m", "l"]);
export type LyricSize = z.infer<typeof lyricSize>;

export const rhymeLettersSetting = z.enum(["always", "auto"]);
export type RhymeLettersSetting = z.infer<typeof rhymeLettersSetting>;

export const shortcutsPreference = createDevicePreference("barz:shortcuts", shortcutsSetting, "on");
export const lyricSizePreference = createDevicePreference("barz:lyric-size", lyricSize, "m");
export const rhymeLettersPreference = createDevicePreference(
  "barz:rhyme-letters",
  rhymeLettersSetting,
  "auto",
);

export function applyLyricSize(root: HTMLElement, size: LyricSize): void {
  root.dataset.lyricSize = size;
}
