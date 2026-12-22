import { SONG_TITLE_MAX } from "@barz/shared";
import { useRef, useState } from "react";
import { useUpdateSong } from "../api/use-song-mutations";

// Renamed in place; Enter or blur saves, Esc puts the old title back. The parent keys it by
// the saved title, so a rename from elsewhere resets it.
export function TitleField({ songId, title }: { songId: string; title: string }) {
  const [value, setValue] = useState(title);
  const update = useUpdateSong(songId);
  const cancelled = useRef(false);

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const next = value.trim();
    if (next === "" || next === title) {
      setValue(title);
      return;
    }
    update.mutate(
      { title: next },
      {
        onError: () => {
          setValue(title);
        },
      },
    );
  };

  return (
    <input
      aria-label="Song title"
      value={value}
      maxLength={SONG_TITLE_MAX}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          cancelled.current = true;
          setValue(title);
          event.currentTarget.blur();
        }
      }}
      className="min-h-11 min-w-0 flex-1 truncate rounded-sm bg-transparent px-1 type-heading text-ink outline-none hover:bg-raised focus-visible:bg-raised md:max-w-72 md:field-sizing-content"
    />
  );
}
