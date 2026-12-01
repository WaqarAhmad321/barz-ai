import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  mix as mixContract,
  mixPatch as mixPatchContract,
  trackPatch as trackPatchContract,
  type Mix,
  type MixPatch,
  type TrackPatch,
} from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { notifyError } from "@/shared/ui/notify";
import { mixKeys, patchMix, patchTrack } from "./mix-api";

const DEBOUNCE_MS = 300;
const CONFLICT = 409;

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Deep merge for the on-screen copy and pending patches; `null` replaces, as the server stores
// nullable settings.
function merge(target: unknown, patch: unknown): unknown {
  if (!isPlain(target) || !isPlain(patch)) return patch === undefined ? target : patch;
  const result: Plain = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) result[key] = merge(result[key], value);
  }
  return result;
}

type Pending = { kind: "mix"; patch: MixPatch } | { kind: "track"; patch: TrackPatch };

function showLocally(mix: Mix, target: string, pending: Pending): Mix {
  const shown =
    pending.kind === "mix"
      ? merge(mix, pending.patch)
      : {
          ...mix,
          tracks: mix.tracks.map((track) =>
            track.id === target ? merge(track, pending.patch) : track,
          ),
        };
  const parsed = mixContract.safeParse(shown);
  return parsed.success ? parsed.data : mix;
}

// Edits show at once and reach the server after 300 ms of quiet, with the revision they were
// based on; when another change got there first, the edit is sent again on the fresh mix.
export function useMixEditor(songId: string, onSaved: () => void) {
  const queryClient = useQueryClient();
  const pending = useRef(new Map<string, Pending>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);

  function current(): Mix | null {
    return queryClient.getQueryData<Mix | null>(mixKeys.mix(songId)) ?? null;
  }

  async function send(target: string, change: Pending, retried = false): Promise<void> {
    const mix = current();
    if (mix === null) return;
    try {
      const saved =
        change.kind === "mix"
          ? await patchMix(songId, mix.revision, change.patch)
          : await patchTrack(songId, mix.revision, target, change.patch);
      queryClient.setQueryData<Mix | null>(mixKeys.mix(songId), () =>
        [...pending.current.entries()].reduce(
          (shown, [key, next]) => showLocally(shown, key, next),
          saved,
        ),
      );
    } catch (error) {
      const problem = toApiError(error);
      if (problem.status === CONFLICT && problem.code === "revision_conflict" && !retried) {
        await queryClient.refetchQueries({ queryKey: mixKeys.mix(songId) });
        await send(target, change, true);
        return;
      }
      notifyError(problem);
      await queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) });
    }
  }

  async function flush(): Promise<void> {
    timer.current = null;
    const batch = [...pending.current.entries()];
    pending.current.clear();
    try {
      for (const [target, change] of batch) {
        await send(target, change);
      }
    } finally {
      setSaving(pending.current.size > 0);
    }
    if (pending.current.size === 0) onSaved();
  }

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  function queue(target: string, change: Pending): void {
    const before = pending.current.get(target);
    const merged: Pending =
      change.kind === "mix"
        ? {
            kind: "mix",
            patch: mixPatchContract.parse(merge(before?.patch ?? {}, change.patch)),
          }
        : {
            kind: "track",
            patch: trackPatchContract.parse(merge(before?.patch ?? {}, change.patch)),
          };
    pending.current.set(target, merged);
    queryClient.setQueryData<Mix | null>(mixKeys.mix(songId), (mix) =>
      mix === undefined || mix === null ? mix : showLocally(mix, target, change),
    );
    setSaving(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush();
    }, DEBOUNCE_MS);
  }

  return {
    saving,
    editMix: (patch: MixPatch) => {
      queue("mix", { kind: "mix", patch });
    },
    editTrack: (trackId: string, patch: TrackPatch) => {
      queue(trackId, { kind: "track", patch });
    },
  };
}
