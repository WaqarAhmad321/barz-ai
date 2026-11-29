import {
  CUSTOM_LANGUAGES_MAX,
  LANGUAGES,
  LANGUAGES_TOTAL_MAX,
  type SongLanguage,
} from "@barz/shared";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useAnnounce } from "@/shared/a11y/announcer-context";
import { Toggle } from "@/shared/ui/toggle";
import { CustomEntries } from "./custom-entries";

type LanguageOption = (typeof LANGUAGES)[number];

function labelOf(id: SongLanguage): string {
  return LANGUAGES.find((language) => language.id === id)?.label ?? id;
}

function moved<Item>(items: readonly Item[], from: number, to: number): Item[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) {
    next.splice(to, 0, item);
  }
  return next;
}

export function LanguagePicker({
  languages,
  customLanguages,
  onLanguagesChange,
  onCustomChange,
  error,
}: {
  languages: readonly SongLanguage[];
  customLanguages: readonly string[];
  onLanguagesChange: (languages: SongLanguage[]) => void;
  onCustomChange: (entries: string[]) => void;
  error: string | undefined;
}) {
  const id = useId();
  const announce = useAnnounce();
  const chipRefs = useRef(new Map<SongLanguage, HTMLButtonElement>());
  const [dragging, setDragging] = useState<SongLanguage | null>(null);
  const atLimit = languages.length + customLanguages.length >= LANGUAGES_TOTAL_MAX;

  const selected = languages
    .map((language) => LANGUAGES.find((option) => option.id === language))
    .filter((option): option is LanguageOption => option !== undefined);
  const unselected = LANGUAGES.filter((option) => !languages.includes(option.id));

  const moveTo = (language: SongLanguage, target: number) => {
    const from = languages.indexOf(language);
    if (from === -1 || target < 0 || target >= languages.length || target === from) {
      return;
    }
    onLanguagesChange(moved(languages, from, target));
    announce(`${labelOf(language)} moved to position ${target + 1} of ${languages.length}`);
    window.requestAnimationFrame(() => {
      chipRefs.current.get(language)?.focus();
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, language: SongLanguage) => {
    const index = languages.indexOf(language);
    if (index === -1) {
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(language, index - 1);
    } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      moveTo(language, index + 1);
    }
  };

  const chip = (option: LanguageOption, position: number | null) => (
    <Toggle
      key={option.id}
      ref={(node: HTMLButtonElement | null) => {
        if (node === null) {
          chipRefs.current.delete(option.id);
        } else {
          chipRefs.current.set(option.id, node);
        }
      }}
      pressed={position !== null}
      disabled={position === null && atLimit}
      draggable={position !== null}
      aria-describedby={`${id}-help`}
      onPressedChange={(pressed) => {
        onLanguagesChange(
          pressed ? [...languages, option.id] : languages.filter((item) => item !== option.id),
        );
      }}
      onKeyDown={(event) => {
        onKeyDown(event, option.id);
      }}
      onDragStart={() => {
        setDragging(option.id);
      }}
      onDragEnd={() => {
        setDragging(null);
      }}
      onDragOver={(event) => {
        if (dragging !== null && position !== null) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (dragging !== null && position !== null) {
          moveTo(dragging, position);
        }
        setDragging(null);
      }}
    >
      {option.label}
      {position === 0 && <span className="type-label text-inherit opacity-80">Primary</span>}
    </Toggle>
  );

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 type-heading">Languages you write in</legend>
      <div className="flex flex-wrap gap-2">
        {selected.map((option, index) => chip(option, index))}
        {unselected.map((option) => chip(option, null))}
      </div>
      <p id={`${id}-help`} className="type-label">
        The first language is your primary. Use the arrow keys or drag to reorder the selected ones.
      </p>
      <CustomEntries
        label="Add your own language"
        entries={customLanguages}
        max={CUSTOM_LANGUAGES_MAX}
        disabled={atLimit}
        onChange={onCustomChange}
      />
      {error !== undefined && <p className="type-label text-danger">{error}</p>}
    </fieldset>
  );
}
