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
type Unsaved = readonly (readonly [target: string, change: Pending])[];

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

// The mix as the artist sees it: the server's copy with every edit not yet saved on top, oldest
// first, so a reload that lands mid-edit never moves a fader back.
function showUnsaved(mix: Mix, unsaved: Unsaved): Mix {
  return unsaved.reduce((shown, [target, change]) => showLocally(shown, target, change), mix);
}

// Edits show at once and reach the server after 300 ms of quiet, with the revision they were
// based on; when another change got there first, the edit is sent again on the fresh mix.
export function useMixEditor(songId: string, onSaved: () => void) {
  const queryClient = useQueryClient();
  const mixKey = mixKeys.mix(songId);
  const pending = useRef(new Map<string, Pending>());
  const inFlight = useRef(new Map<string, Pending>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<Unsaved>([]);

  function publishUnsaved(): void {
    setUnsaved([...inFlight.current.entries(), ...pending.current.entries()]);
  }

  // A reload already on its way holds the mix from before this edit; cancelling it keeps it from
  // landing over a newer save.
  function cancelReloads(): Promise<void> {
    return queryClient.cancelQueries({ queryKey: mixKey });
  }

  function current(): Mix | null {
    return queryClient.getQueryData<Mix | null>(mixKey) ?? null;
  }

  async function send(target: string, change: Pending, retried = false): Promise<void> {
    const mix = current();
    if (mix === null) return;
    try {
      const saved =
        change.kind === "mix"
          ? await patchMix(songId, mix.revision, change.patch)
          : await patchTrack(songId, mix.revision, target, change.patch);
      await cancelReloads();
      queryClient.setQueryData<Mix | null>(mixKey, saved);
    } catch (error) {
      const problem = toApiError(error);
      if (problem.status === CONFLICT && problem.code === "revision_conflict" && !retried) {
        await queryClient.refetchQueries({ queryKey: mixKey });
        await send(target, change, true);
        return;
      }
      notifyError(problem);
      await queryClient.invalidateQueries({ queryKey: mixKey });
    }
  }

  async function flush(): Promise<void> {
    timer.current = null;
    const batch = [...pending.current.entries()];
    pending.current.clear();
    for (const [target, change] of batch) inFlight.current.set(target, change);
    try {
      for (const [target, change] of batch) {
        await send(target, change);
        if (inFlight.current.get(target) === change) inFlight.current.delete(target);
        publishUnsaved();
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
    publishUnsaved();
    void cancelReloads();
    setSaving(true);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush();
    }, DEBOUNCE_MS);
  }

  return {
    saving,
    shown: (mix: Mix) => showUnsaved(mix, unsaved),
    editMix: (patch: MixPatch) => {
      queue("mix", { kind: "mix", patch });
    },
    editTrack: (trackId: string, patch: TrackPatch) => {
      queue(trackId, { kind: "track", patch });
    },
  };
}
