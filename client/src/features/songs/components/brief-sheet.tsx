import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BRIEF_BPM_MAX,
  BRIEF_BPM_MIN,
  BRIEF_MOODS_MAX,
  LANGUAGE_BALANCES,
  SONG_LANGUAGES,
  SONG_MOODS,
  type Brief,
  type BriefPatch,
  type SongDetail,
} from "@barz/shared";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { cn } from "@/shared/lib/utils";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { Textarea } from "@/shared/ui/textarea";
import { useSaveBrief } from "../api/use-song-mutations";

const FIELD_SAVE_MS = 800;
const THEME_FIELD_ID = "brief-theme";

const LANGUAGE_LABELS: Record<(typeof SONG_LANGUAGES)[number], string> = {
  roman_urdu: "Roman Urdu",
  english: "English",
  punjabi: "Punjabi",
  urdu: "Urdu script",
};

const BALANCE_LABELS: Record<(typeof LANGUAGE_BALANCES)[number], string> = {
  mostly_urdu: "Mostly Urdu",
  balanced: "Balanced",
  mostly_english: "Mostly English",
};

type FieldState = "idle" | "saving" | "saved";

// Each field saves on its own, 800 ms after typing stops, with its own tick and errors.
function useFieldSaver(songId: string) {
  const update = useSaveBrief(songId);
  const timers = useRef(new Map<string, number>());
  const [states, setStates] = useState<Record<string, FieldState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const send = (field: string, patch: BriefPatch) => {
    setStates((current) => ({ ...current, [field]: "saving" }));
    update.mutate(
      { brief: patch },
      {
        onSuccess: () => {
          setStates((current) => ({ ...current, [field]: "saved" }));
          setErrors((current) => ({ ...current, [field]: "" }));
        },
        onError: (error) => {
          setStates((current) => ({ ...current, [field]: "idle" }));
          const message =
            error instanceof ApiError
              ? (Object.values(error.fieldErrors)[0]?.[0] ?? messageForError(error))
              : "Couldn't save this field.";
          setErrors((current) => ({ ...current, [field]: message }));
        },
      },
    );
  };

  const schedule = (field: string, patch: BriefPatch, immediate = false) => {
    const existing = timers.current.get(field);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    if (immediate) {
      send(field, patch);
      return;
    }
    timers.current.set(
      field,
      window.setTimeout(() => {
        timers.current.delete(field);
        send(field, patch);
      }, FIELD_SAVE_MS),
    );
  };

  return { schedule, states, errors };
}

function FieldShell({
  id,
  label,
  state,
  error,
  children,
}: {
  id: string;
  label: string;
  state: FieldState | undefined;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {state === "saved" && (
          <span className="flex items-center gap-1 type-label text-ink-soft">
            <Check className="size-3.5 text-success" aria-hidden /> Saved
          </span>
        )}
        {state === "saving" && <span className="type-label text-ink-soft">Saving…</span>}
      </div>
      {children}
      {error !== undefined && error !== "" && (
        <p id={`${id}-error`} className="type-label text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

const nullIfBlank = (value: string) => (value.trim() === "" ? null : value);
const bpmOrNull = (value: string) => (value.trim() === "" ? null : Number(value));

function BriefFields({ song }: { song: SongDetail }) {
  const [brief, setBrief] = useState<Brief>(song.brief);
  const { schedule, states, errors } = useFieldSaver(song.id);
  const described = (field: string) => (errors[field] ? `${field}-error` : undefined);

  const text = (field: "theme" | "tone" | "story" | "notes", value: string) => {
    setBrief((current) => ({ ...current, [field]: value }));
    schedule(field, { [field]: nullIfBlank(value) });
  };

  return (
    <div className="flex flex-col gap-5">
      <FieldShell
        id={THEME_FIELD_ID}
        label="What's this song about?"
        state={states.theme}
        error={errors.theme}
      >
        <Input
          id={THEME_FIELD_ID}
          value={brief.theme ?? ""}
          placeholder="Late nights in Lahore, chasing a dream"
          aria-describedby={described("theme")}
          onChange={(event) => {
            text("theme", event.target.value);
          }}
        />
      </FieldShell>

      <fieldset className="flex flex-col gap-2">
        <legend className="type-ui text-ink">Mood (up to {BRIEF_MOODS_MAX})</legend>
        <div className="flex flex-wrap gap-2">
          {SONG_MOODS.map((mood) => {
            const on = brief.moods.includes(mood);
            const full = !on && brief.moods.length >= BRIEF_MOODS_MAX;
            return (
              <button
                key={mood}
                type="button"
                aria-pressed={on}
                disabled={full}
                onClick={() => {
                  const moods = on ? brief.moods.filter((m) => m !== mood) : [...brief.moods, mood];
                  setBrief((current) => ({ ...current, moods }));
                  schedule("moods", { moods }, true);
                }}
                className={cn(
                  "min-h-9 rounded-full border px-3 type-label capitalize transition-colors",
                  on
                    ? "border-ink bg-ink text-page"
                    : "border-control text-ink-soft hover:text-ink",
                  full && "opacity-50",
                )}
              >
                {mood}
              </button>
            );
          })}
        </div>
      </fieldset>

      <FieldShell id="brief-tone" label="Tone" state={states.tone} error={errors.tone}>
        <Input
          id="brief-tone"
          value={brief.tone ?? ""}
          placeholder="Hungry, hopeful"
          aria-describedby={described("tone")}
          onChange={(event) => {
            text("tone", event.target.value);
          }}
        />
      </FieldShell>

      <FieldShell id="brief-story" label="Story" state={states.story} error={errors.story}>
        <Textarea
          id="brief-story"
          rows={3}
          value={brief.story ?? ""}
          aria-describedby={described("story")}
          onChange={(event) => {
            text("story", event.target.value);
          }}
        />
      </FieldShell>

      <FieldShell id="brief-notes" label="Notes" state={states.notes} error={errors.notes}>
        <Textarea
          id="brief-notes"
          rows={4}
          value={brief.notes ?? ""}
          aria-describedby={described("notes")}
          onChange={(event) => {
            text("notes", event.target.value);
          }}
        />
      </FieldShell>

      <div className="grid grid-cols-2 gap-3">
        {(["bpm_min", "bpm_max"] as const).map((field) => (
          <FieldShell
            key={field}
            id={`brief-${field}`}
            label={field === "bpm_min" ? "Target BPM from" : "to"}
            state={states[field]}
            error={errors[field] ?? (field === "bpm_max" ? errors["brief.bpm_min"] : undefined)}
          >
            <Input
              id={`brief-${field}`}
              type="number"
              inputMode="numeric"
              min={BRIEF_BPM_MIN}
              max={BRIEF_BPM_MAX}
              value={brief[field] ?? ""}
              aria-describedby={described(field)}
              onChange={(event) => {
                const value = bpmOrNull(event.target.value);
                setBrief((current) => ({ ...current, [field]: value }));
                if (value === null || (value >= BRIEF_BPM_MIN && value <= BRIEF_BPM_MAX)) {
                  schedule(field, { [field]: value });
                }
              }}
            />
          </FieldShell>
        ))}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="type-ui text-ink">Languages</legend>
        <div className="flex flex-wrap gap-2">
          {SONG_LANGUAGES.map((language) => {
            const on = brief.language_mix.languages.includes(language);
            const last = on && brief.language_mix.languages.length === 1;
            return (
              <button
                key={language}
                type="button"
                aria-pressed={on}
                disabled={last}
                onClick={() => {
                  const languages = on
                    ? brief.language_mix.languages.filter((l) => l !== language)
                    : [...brief.language_mix.languages, language];
                  setBrief((current) => ({
                    ...current,
                    language_mix: { ...current.language_mix, languages },
                  }));
                  schedule("languages", { language_mix: { languages } }, true);
                }}
                className={cn(
                  "min-h-9 rounded-full border px-3 type-label transition-colors",
                  on
                    ? "border-ink bg-ink text-page"
                    : "border-control text-ink-soft hover:text-ink",
                )}
              >
                {LANGUAGE_LABELS[language]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="type-ui text-ink">Balance</legend>
        <div className="flex flex-wrap gap-2">
          {LANGUAGE_BALANCES.map((balance) => (
            <button
              key={balance}
              type="button"
              aria-pressed={brief.language_mix.balance === balance}
              onClick={() => {
                setBrief((current) => ({
                  ...current,
                  language_mix: { ...current.language_mix, balance },
                }));
                schedule("balance", { language_mix: { balance } }, true);
              }}
              className={cn(
                "min-h-9 rounded-full border px-3 type-label transition-colors",
                brief.language_mix.balance === balance
                  ? "border-ink bg-ink text-page"
                  : "border-control text-ink-soft hover:text-ink",
              )}
            >
              {BALANCE_LABELS[balance]}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function BriefSheet({
  song,
  open,
  onOpenChange,
  focusTheme,
}: {
  song: SongDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  focusTheme: boolean;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md"
        onOpenAutoFocus={(event) => {
          if (focusTheme) {
            event.preventDefault();
            document.getElementById(THEME_FIELD_ID)?.focus();
          }
        }}
      >
        <SheetHeader>
          <SheetTitle>Brief</SheetTitle>
          <SheetDescription>What the song is about. The co-writer reads this too.</SheetDescription>
        </SheetHeader>
        {open && <BriefFields song={song} />}
      </SheetContent>
    </Sheet>
  );
}
