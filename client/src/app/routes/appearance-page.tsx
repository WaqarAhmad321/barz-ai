import { useId } from "react";
import { Link } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { cn } from "@/shared/lib/utils";
import { usePreference } from "@/shared/preferences/device-preference";
import {
  lyricSize,
  lyricSizePreference,
  rhymeLettersPreference,
  shortcutsPreference,
  type LyricSize,
} from "@/shared/preferences/preferences";
import {
  setThemeChoice,
  themeChoice,
  useThemeChoice,
  type ThemeChoice,
} from "@/shared/theme/theme";
import { RadioGroup, RadioGroupItem } from "@/shared/ui/radio-group";
import { Switch } from "@/shared/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

const THEME_OPTIONS: readonly { value: ThemeChoice; label: string; hint: string }[] = [
  { value: "dark", label: "Dark", hint: "The booth at night" },
  { value: "light", label: "Light", hint: "Daylight" },
  { value: "system", label: "System", hint: "Follows this device" },
];

const LYRIC_SIZE_LABELS: Record<LyricSize, string> = { s: "S", m: "M", l: "L" };
const LYRIC_SIZE_NAMES: Record<LyricSize, string> = { s: "Small", m: "Medium", l: "Large" };

function ThemeSwatch({ theme }: { theme: "dark" | "light" }) {
  return (
    <div data-theme={theme} className="flex h-full flex-1 gap-1.5 bg-page p-2.5">
      <div className="flex w-5 flex-col gap-1.5 rounded-xs bg-surface p-1">
        <span className="h-1 rounded-full bg-ink-faint" />
        <span className="h-1 rounded-full bg-line" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 pt-1">
        <span className="h-1.5 w-4/5 rounded-full bg-ink" />
        <span className="h-0.5 w-2/5 rounded-full bg-rhyme-1" />
        <span className="h-1.5 w-3/5 rounded-full bg-ink-soft" />
        <span className="h-0.5 w-1/4 rounded-full bg-rhyme-1" />
        <span className="mt-auto h-2.5 w-8 self-end rounded-xs bg-primary" />
      </div>
    </div>
  );
}

function ThemePreview({ value }: { value: ThemeChoice }) {
  if (value === "system") {
    return (
      <div className="flex h-24 overflow-hidden rounded-sm border border-line">
        <ThemeSwatch theme="light" />
        <ThemeSwatch theme="dark" />
      </div>
    );
  }
  return (
    <div className="flex h-24 overflow-hidden rounded-sm border border-line">
      <ThemeSwatch theme={value} />
    </div>
  );
}

function SettingRow({
  title,
  description,
  control,
  labelId,
}: {
  title: string;
  description: string;
  control: React.ReactNode;
  labelId: string;
}) {
  return (
    <div className="flex items-start justify-between gap-6 border-t border-line py-5">
      <div className="flex flex-col gap-1">
        <h2 id={labelId} className="type-heading">
          {title}
        </h2>
        <p className="type-body text-ink-soft">{description}</p>
      </div>
      <div className="shrink-0 pt-0.5">{control}</div>
    </div>
  );
}

export function AppearancePage() {
  const theme = useThemeChoice();
  const shortcuts = usePreference(shortcutsPreference);
  const size = usePreference(lyricSizePreference);
  const rhymeLetters = usePreference(rhymeLettersPreference);
  const ids = useId();

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <PageTitle parts={["Appearance", "Settings"]} />
      <header className="flex flex-col gap-2">
        <h1 className="type-display">Appearance</h1>
        <p className="type-body text-ink-soft">Saved on this device and applied right away.</p>
      </header>

      <section aria-labelledby={`${ids}-theme`} className="flex flex-col gap-4">
        <h2 id={`${ids}-theme`} className="type-heading">
          Theme
        </h2>
        <RadioGroup
          aria-labelledby={`${ids}-theme`}
          value={theme}
          onValueChange={(value) => {
            const parsed = themeChoice.safeParse(value);
            if (parsed.success) {
              setThemeChoice(parsed.data);
            }
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          {THEME_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer flex-col gap-3 rounded-md border border-line bg-surface p-3 transition-colors duration-micro hover:border-control",
                theme === option.value && "border-ink",
              )}
            >
              <ThemePreview value={option.value} />
              <span className="flex items-center gap-3">
                <RadioGroupItem value={option.value} aria-describedby={`${ids}-${option.value}`} />
                <span className="flex flex-col">
                  <span className="type-ui text-ink">{option.label}</span>
                  <span id={`${ids}-${option.value}`} className="type-label">
                    {option.hint}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </section>

      <div className="flex flex-col">
        <SettingRow
          labelId={`${ids}-shortcuts`}
          title="Single-key shortcuts"
          description="Keys like N for a new song or ? for the shortcut list. Turn them off if they get in the way; Ctrl and Cmd shortcuts keep working."
          control={
            <Switch
              aria-labelledby={`${ids}-shortcuts`}
              checked={shortcuts === "on"}
              onCheckedChange={(checked) => {
                shortcutsPreference.set(checked ? "on" : "off");
              }}
            />
          }
        />
        <SettingRow
          labelId={`${ids}-lyric-size`}
          title="Lyric text size"
          description="How big your bars are in the editor and the teleprompter."
          control={
            <ToggleGroup
              type="single"
              aria-labelledby={`${ids}-lyric-size`}
              value={size}
              onValueChange={(value) => {
                const parsed = lyricSize.safeParse(value);
                if (parsed.success) {
                  lyricSizePreference.set(parsed.data);
                }
              }}
              className="gap-1"
            >
              {lyricSize.options.map((option) => (
                <ToggleGroupItem
                  key={option}
                  value={option}
                  aria-label={LYRIC_SIZE_NAMES[option]}
                  className="min-w-11 px-0"
                >
                  {LYRIC_SIZE_LABELS[option]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          }
        />
        <SettingRow
          labelId={`${ids}-rhyme-letters`}
          title="Always show rhyme letters"
          description="Shows each rhyme family's letter next to its marks, not only when a section has more than five families."
          control={
            <Switch
              aria-labelledby={`${ids}-rhyme-letters`}
              checked={rhymeLetters === "always"}
              onCheckedChange={(checked) => {
                rhymeLettersPreference.set(checked ? "always" : "auto");
              }}
            />
          }
        />
      </div>

      <p className="type-body text-ink-soft">
        The data behind rhymes and pronunciation is listed in{" "}
        <Link to="/credits" className="text-ink underline underline-offset-4">
          Credits
        </Link>
        .
      </p>
    </div>
  );
}
