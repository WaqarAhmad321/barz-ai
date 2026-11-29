import { CUSTOM_GENRES_MAX, GENRES, GENRES_TOTAL_MAX, type GenreId } from "@barz/shared";
import { useId } from "react";
import { Toggle } from "@/shared/ui/toggle";
import { CustomEntries } from "./custom-entries";

export function GenrePicker({
  genres,
  customGenres,
  onGenresChange,
  onCustomChange,
  error,
}: {
  genres: readonly GenreId[];
  customGenres: readonly string[];
  onGenresChange: (genres: GenreId[]) => void;
  onCustomChange: (entries: string[]) => void;
  error: string | undefined;
}) {
  const id = useId();
  const atLimit = genres.length + customGenres.length >= GENRES_TOTAL_MAX;

  return (
    <fieldset
      className="flex flex-col gap-3"
      aria-describedby={error === undefined ? undefined : `${id}-error`}
    >
      <legend className="mb-1 type-heading">Genres</legend>
      <div className="flex flex-wrap gap-2">
        {GENRES.map((genre) => {
          const selected = genres.includes(genre.id);
          return (
            <Toggle
              key={genre.id}
              pressed={selected}
              disabled={!selected && atLimit}
              onPressedChange={(pressed) => {
                onGenresChange(
                  pressed ? [...genres, genre.id] : genres.filter((item) => item !== genre.id),
                );
              }}
            >
              {genre.label}
            </Toggle>
          );
        })}
      </div>
      <CustomEntries
        label="Add your own genre"
        entries={customGenres}
        max={CUSTOM_GENRES_MAX}
        disabled={atLimit}
        onChange={onCustomChange}
      />
      {error !== undefined && (
        <p id={`${id}-error`} className="type-label text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
