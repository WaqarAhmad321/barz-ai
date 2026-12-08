import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { USER_PRESETS_MAX, userPresetName, type MixTrack } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { notifyError } from "@/shared/ui/notify";
import { createUserPreset, deleteUserPreset, mixKeys, userPresetsQuery } from "../api/mix-api";

const saveForm = z.object({ name: userPresetName });
type SaveForm = z.infer<typeof saveForm>;

// The artist's own presets: save the selected track's sound under a name, apply one to the
// track, or delete it. A preset holds the preset, macros, overrides and effect order.
export function MyPresets({
  track,
  onApply,
}: {
  readonly track: MixTrack;
  readonly onApply: (userPresetId: string) => void;
}) {
  const queryClient = useQueryClient();
  const saved = useQuery(userPresetsQuery());
  const refresh = () => queryClient.invalidateQueries({ queryKey: mixKeys.userPresets() });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SaveForm>({ resolver: zodResolver(saveForm), defaultValues: { name: "" } });
  const create = useMutation({
    mutationFn: (name: string) =>
      createUserPreset({
        name,
        preset: track.preset,
        macros: track.macros,
        overrides: track.overrides,
        stage_order: [...track.stage_order],
      }),
    onSuccess: () => {
      reset();
      return refresh();
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const remove = useMutation({
    mutationFn: deleteUserPreset,
    onSuccess: refresh,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const items = saved.data?.items ?? [];

  return (
    <section
      aria-labelledby="my-presets-title"
      className="grid gap-3 rounded-md border border-line p-3"
    >
      <h3 id="my-presets-title" className="type-heading">
        My presets
      </h3>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) =>
          void handleSubmit((values) => {
            create.mutate(values.name);
          })(event)
        }
      >
        <div className="grid gap-1">
          <Label htmlFor="my-preset-name">Preset name</Label>
          <Input
            id="my-preset-name"
            className="w-56"
            {...register("name")}
            aria-invalid={errors.name !== undefined}
            aria-describedby={errors.name === undefined ? undefined : "my-preset-name-error"}
          />
        </div>
        <Button type="submit" disabled={create.isPending || items.length >= USER_PRESETS_MAX}>
          <Bookmark aria-hidden />
          Save this track's sound
        </Button>
        {errors.name !== undefined && (
          <p id="my-preset-name-error" className="w-full type-label text-danger">
            {errors.name.message}
          </p>
        )}
      </form>
      {saved.isPending && <p className="type-label text-ink-soft">Loading your presets…</p>}
      {saved.isError && (
        <p role="alert" className="type-label text-danger">
          Your presets didn't load.{" "}
          <Button variant="link" onClick={() => void saved.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {saved.isSuccess && items.length === 0 && (
        <p className="type-label text-ink-soft">
          No saved presets yet. Shape a track, then save its sound here.
        </p>
      )}
      {items.length > 0 && (
        <ul aria-label="Saved presets" className="grid gap-2">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate type-body">{item.name}</span>
              <Button
                variant="secondary"
                size="dense"
                aria-label={`Apply ${item.name}`}
                onClick={() => {
                  onApply(item.id);
                }}
              >
                Apply
              </Button>
              <Button
                variant="ghost"
                size="dense"
                aria-label={`Delete ${item.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate(item.id);
                }}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
