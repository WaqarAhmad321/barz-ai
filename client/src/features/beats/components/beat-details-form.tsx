import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  BEAT_TAGS_MAX,
  CUSTOM_TAGS_MAX,
  customTag,
  GENRES,
  SONG_MOODS,
  type BeatDetail,
  type BeatPatch,
  type GenreId,
  type SongMood,
} from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import { beatTagsQuery } from "../api/beats-keys";
import { moodLabel } from "../lib/labels";

const detailsForm = z.object({
  title: z.string().trim().min(1, "Give the beat a title.").max(120),
  producer: z.string().trim().max(120),
  license_note: z.string().trim().max(500),
  notes: z.string().trim().max(2000),
});
type DetailsForm = z.infer<typeof detailsForm>;

function orNull(value: string): string | null {
  return value === "" ? null : value;
}

export function BeatDetailsForm({
  beat,
  saving,
  onSave,
}: {
  beat: BeatDetail;
  saving: boolean;
  onSave: (patch: BeatPatch) => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<DetailsForm>({
    resolver: zodResolver(detailsForm),
    defaultValues: {
      title: beat.title,
      producer: beat.producer ?? "",
      license_note: beat.license_note ?? "",
      notes: beat.notes ?? "",
    },
  });
  return (
    <form
      aria-label="Details"
      className="grid gap-3 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) =>
        void handleSubmit((values) => {
          onSave({
            title: values.title,
            producer: orNull(values.producer),
            license_note: orNull(values.license_note),
            notes: orNull(values.notes),
          });
        })(event)
      }
    >
      <h2 className="type-heading">Details</h2>
      <label className="grid gap-1">
        <span className="type-label text-ink-soft">Title</span>
        <Input
          {...register("title")}
          aria-invalid={errors.title !== undefined}
          aria-describedby={errors.title === undefined ? undefined : "beat-title-error"}
        />
        {errors.title !== undefined && (
          <span id="beat-title-error" className="type-label text-danger">
            {errors.title.message}
          </span>
        )}
      </label>
      <label className="grid gap-1">
        <span className="type-label text-ink-soft">Producer</span>
        <Input {...register("producer")} />
      </label>
      <label className="grid gap-1">
        <span className="type-label text-ink-soft">Licence note</span>
        <Textarea
          {...register("license_note")}
          className="min-h-16"
          placeholder="Where the beat came from and its lease terms"
        />
      </label>
      <label className="grid gap-1">
        <span className="type-label text-ink-soft">Notes</span>
        <Textarea {...register("notes")} className="min-h-16" />
      </label>
      <Button type="submit" className="justify-self-start" disabled={!isDirty || saving}>
        Save details
      </Button>
    </form>
  );
}

export function BeatTagEditor({
  beat,
  saving,
  onSave,
}: {
  beat: BeatDetail;
  saving: boolean;
  onSave: (patch: BeatPatch) => void;
}) {
  const suggestions = useQuery(beatTagsQuery());
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function toggle<Value extends string>(list: readonly Value[], value: Value): Value[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  function addTag() {
    const parsed = customTag.safeParse(draft);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Use 2 to 30 letters, digits, spaces or hyphens.",
      );
      return;
    }
    if (beat.custom_tags.length >= CUSTOM_TAGS_MAX && !beat.custom_tags.includes(parsed.data)) {
      setError(`A beat can have ${String(CUSTOM_TAGS_MAX)} custom tags.`);
      return;
    }
    setError(null);
    setDraft("");
    onSave({ custom_tags: [...new Set([...beat.custom_tags, parsed.data])] });
  }

  return (
    <section aria-label="Tags" className="grid gap-3 rounded-md border border-line bg-surface p-4">
      <h2 className="type-heading">Tags</h2>
      <div role="group" aria-label="Moods" className="flex flex-wrap gap-1">
        {SONG_MOODS.map((mood: SongMood) => {
          const on = beat.moods.includes(mood);
          return (
            <Button
              key={mood}
              size="dense"
              variant={on ? "secondary" : "ghost"}
              aria-pressed={on}
              disabled={saving || (!on && beat.moods.length >= BEAT_TAGS_MAX)}
              onClick={() => {
                onSave({ moods: toggle(beat.moods, mood) });
              }}
            >
              {moodLabel(mood)}
            </Button>
          );
        })}
      </div>
      <div role="group" aria-label="Genres" className="flex flex-wrap gap-1">
        {GENRES.map((genre) => {
          const id: GenreId = genre.id;
          const on = beat.genres.includes(id);
          return (
            <Button
              key={id}
              size="dense"
              variant={on ? "secondary" : "ghost"}
              aria-pressed={on}
              disabled={saving || (!on && beat.genres.length >= BEAT_TAGS_MAX)}
              onClick={() => {
                onSave({ genres: toggle(beat.genres, id) });
              }}
            >
              {genre.label}
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1">
        {beat.custom_tags.map((tag) => (
          <Button
            key={tag}
            size="dense"
            variant="secondary"
            aria-label={`Remove tag ${tag}`}
            disabled={saving}
            onClick={() => {
              onSave({ custom_tags: beat.custom_tags.filter((item) => item !== tag) });
            }}
          >
            {tag} ×
          </Button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addTag();
        }}
      >
        <label className="sr-only" htmlFor="beat-custom-tag">
          Add a tag
        </label>
        <Input
          id="beat-custom-tag"
          list="beat-tag-suggestions"
          value={draft}
          placeholder="Add a tag, like late night"
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : "beat-tag-error"}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        <datalist id="beat-tag-suggestions">
          {(suggestions.data?.items ?? []).map((item) => (
            <option key={item.tag} value={item.tag} />
          ))}
        </datalist>
        <Button type="submit" variant="secondary" disabled={saving || draft.trim() === ""}>
          Add
        </Button>
      </form>
      {error !== null && (
        <p id="beat-tag-error" className="type-label text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
