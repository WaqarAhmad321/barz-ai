import { ARTIST_NAME_MAX, BIO_MAX } from "@barz/shared";
import { useId } from "react";
import {
  Controller,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
} from "react-hook-form";
import { cn } from "@/shared/lib/utils";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";
import type { ProfileForm } from "../lib/profile-form";
import { GenrePicker } from "./genre-picker";
import { LanguagePicker } from "./language-picker";

interface FieldGroupProps {
  control: Control<ProfileForm>;
  errors: FieldErrors<ProfileForm>;
}

function Counter({ id, length, max }: { id: string; length: number; max: number }) {
  return (
    <p id={id} className={cn("type-label tabular-nums", length > max && "text-danger")}>
      {length} / {max}
    </p>
  );
}

export function ArtistNameField({
  register,
  control,
  errors,
}: FieldGroupProps & { register: UseFormRegister<ProfileForm> }) {
  const id = useId();
  const value = useWatch({ control, name: "artist_name" });
  const error = errors.artist_name?.message;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Artist name</Label>
      <Input
        id={id}
        autoComplete="nickname"
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? `${id}-count` : `${id}-count ${id}-error`}
        {...register("artist_name")}
      />
      <div aria-live="polite">
        <Counter id={`${id}-count`} length={Array.from(value).length} max={ARTIST_NAME_MAX} />
      </div>
      {error !== undefined && (
        <p id={`${id}-error`} className="type-label text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function BioField({
  register,
  control,
  errors,
}: FieldGroupProps & { register: UseFormRegister<ProfileForm> }) {
  const id = useId();
  const value = useWatch({ control, name: "bio" });
  const error = errors.bio?.message;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Bio</Label>
      <Textarea
        id={id}
        rows={4}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? `${id}-count` : `${id}-count ${id}-error`}
        {...register("bio")}
      />
      <div aria-live="polite">
        <Counter id={`${id}-count`} length={Array.from(value).length} max={BIO_MAX} />
      </div>
      {error !== undefined && (
        <p id={`${id}-error`} className="type-label text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function LanguageField({ control, errors }: FieldGroupProps) {
  return (
    <Controller
      control={control}
      name="languages"
      render={({ field: languages }) => (
        <Controller
          control={control}
          name="custom_languages"
          render={({ field: custom }) => (
            <LanguagePicker
              languages={languages.value}
              customLanguages={custom.value}
              onLanguagesChange={languages.onChange}
              onCustomChange={custom.onChange}
              error={errors.languages?.message ?? errors.custom_languages?.message}
            />
          )}
        />
      )}
    />
  );
}

export function GenreField({ control, errors }: FieldGroupProps) {
  return (
    <Controller
      control={control}
      name="genres"
      render={({ field: genres }) => (
        <Controller
          control={control}
          name="custom_genres"
          render={({ field: custom }) => (
            <GenrePicker
              genres={genres.value}
              customGenres={custom.value}
              onGenresChange={genres.onChange}
              onCustomChange={custom.onChange}
              error={errors.genres?.message ?? errors.custom_genres?.message}
            />
          )}
        />
      )}
    />
  );
}
