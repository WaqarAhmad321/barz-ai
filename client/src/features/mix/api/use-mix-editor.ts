import { useQueryClient } from "@tanstack/react-query";
import { startTransition, useEffect, useEffectEvent, useRef, useState } from "react";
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
// The audio service works these out, so their sound arrives with the save: send them at once.
const SERVER_RESOLVED = ["preset", "macros"] as const satisfies readonly (keyof TrackPatch)[];
const QUICK_DEBOUNCE_MS = 40;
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

function saveDelay(change: Pending): number {
  if (change.kind === "mix")
    return change.patch.style === undefined ? DEBOUNCE_MS : QUICK_DEBOUNCE_MS;
  return SERVER_RESOLVED.some((field) => field in change.patch) ? QUICK_DEBOUNCE_MS : DEBOUNCE_MS;
}

// Edits are in `latest` at once and reach the server after a short quiet, one save at a time,
// with the revision they were based on; when another change got there first, the edit is sent
// again on the fresh mix. The page re-renders as a transition, so it never holds up the control
// being moved.
export function useMixEditor(songId: string, onSaved: () => void) {
  const queryClient = useQueryClient();
  const mixKey = mixKeys.mix(songId);
  const pending = useRef(new Map<string, Pending>());
  const inFlight = useRef(new Map<string, Pending>());
  const flushing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<Unsaved>([]);

  function unsavedNow(): Unsaved {
    return [...inFlight.current.entries(), ...pending.current.entries()];
  }

  function publishUnsaved(): void {
    startTransition(() => {
      setUnsaved(unsavedNow());
    });
  }

  function latest(): Mix | null {
    const mix = current();
    return mix === null ? null : showUnsaved(mix, unsavedNow());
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
    if (flushing.current) return;
    flushing.current = true;
    try {
      while (pending.current.size > 0) {
        const batch = [...pending.current.entries()];
        pending.current.clear();
        for (const [target, change] of batch) inFlight.current.set(target, change);
        for (const [target, change] of batch) {
          await send(target, change);
          inFlight.current.delete(target);
          publishUnsaved();
        }
      }
    } finally {
      flushing.current = false;
      setSaving(false);
    }
    onSaved();
  }

  // Leaving the page keeps the last move.
  const flushOnLeave = useEffectEvent(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    void flush();
  });
  useEffect(
    () => () => {
      flushOnLeave();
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
    const delay = saveDelay(change);
    if (timer.current !== null) {
      // A knob still turning would push a quick save back for as long as it moves.
      if (delay === QUICK_DEBOUNCE_MS) return;
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      void flush();
    }, delay);
  }

  return {
    saving,
    latest,
    shown: (mix: Mix) => showUnsaved(mix, unsaved),
    editMix: (patch: MixPatch) => {
      queue("mix", { kind: "mix", patch });
    },
    editTrack: (trackId: string, patch: TrackPatch) => {
      queue(trackId, { kind: "track", patch });
    },
  };
}
