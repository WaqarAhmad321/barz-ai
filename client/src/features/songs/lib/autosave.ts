import { draft as draftSchema, draftConflictCurrent, type Draft } from "@barz/shared";
import { z } from "zod";
import { ApiError } from "@/shared/api/api-error";
import { isBlank } from "./editor-ops";
import { mergeDrafts } from "./merge-drafts";

export const SAVE_DEBOUNCE_MS = 1000;
export const SAVE_MAX_WAIT_MS = 5000;
export const COPY_THROTTLE_MS = 500;
export const RETRY_DELAYS_MS = [2000, 5000, 10_000, 30_000] as const;
const REVISION_CONFLICT = 409;
const BAD_REQUEST = 400;
const UNAUTHENTICATED = 401;

export type SaveStateKind = "saved" | "unsaved" | "saving" | "offline" | "error";

export interface SaveSnapshot {
  readonly kind: SaveStateKind;
  readonly revision: number;
  readonly saved_at: Date | null;
  readonly merged: boolean;
  readonly message: string | null;
}

export interface Confirmed {
  readonly draft: Draft;
  readonly revision: number;
}

export interface DeviceCopy {
  readonly base_revision: number;
  readonly base_draft: Draft;
  readonly local_draft: Draft;
}

export const deviceCopySchema = z.object({
  base_revision: z.number().int().min(0),
  base_draft: draftSchema,
  local_draft: draftSchema,
});

export interface Clock {
  now(): number;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export interface AutosaveOptions {
  readonly initial: Confirmed & { readonly saved_at: Date | null };
  // The editor's draft at start, when it differs from the confirmed one (a recovered copy).
  readonly local?: Draft;
  readonly replaceDraft: (draft: Draft, conflictBarIds: readonly string[]) => void;
  readonly save: (
    baseRevision: number,
    draft: Draft,
  ) => Promise<{ revision: number; draft_updated_at: string }>;
  readonly writeCopy: (copy: DeviceCopy | null) => void;
  readonly isOnline: () => boolean;
  readonly onConfirmed?: (confirmed: Confirmed) => void;
  readonly clock?: Clock;
}

const browserClock: Clock = {
  now: () => Date.now(),
  setTimeout: (handler, ms) => window.setTimeout(handler, ms),
  clearTimeout: (id) => {
    window.clearTimeout(id);
  },
};

const conflictProblem = z.object({ current: draftConflictCurrent });

// The draft with nothing in it reads the same however the editor shaped its empty state.
export function sameDraft(a: Draft, b: Draft): boolean {
  if (isBlank(a) && isBlank(b)) {
    return true;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function describeLimit(error: ApiError): string {
  const first = Object.values(error.fieldErrors)[0]?.[0];
  return first === undefined
    ? "These lyrics break a draft limit, so they're kept on this device until you fix them."
    : `Not saved: ${first} Your lyrics are kept on this device.`;
}

export class AutosaveController {
  private confirmed: Confirmed;
  private local: Draft;
  private snapshot: SaveSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly confirmedListeners = new Set<(confirmed: Confirmed) => void>();
  private readonly clock: Clock;
  private debounceTimer: number | null = null;
  private maxWaitTimer: number | null = null;
  private retryTimer: number | null = null;
  private copyTimer: number | null = null;
  private retryAttempt = 0;
  private inFlight: Promise<void> | null = null;
  private disposed = false;

  private readonly options: AutosaveOptions;

  constructor(options: AutosaveOptions) {
    this.options = options;
    this.clock = options.clock ?? browserClock;
    this.confirmed = { draft: options.initial.draft, revision: options.initial.revision };
    this.local = options.local ?? options.initial.draft;
    this.snapshot = {
      kind: "saved",
      revision: options.initial.revision,
      saved_at: options.initial.saved_at,
      merged: false,
      message: null,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SaveSnapshot => this.snapshot;

  // Told about every revision the server confirms, for other tabs of the same song.
  onConfirmed(listener: (confirmed: Confirmed) => void): () => void {
    this.confirmedListeners.add(listener);
    return () => this.confirmedListeners.delete(listener);
  }

  private announce(confirmed: Confirmed): void {
    this.options.onConfirmed?.(confirmed);
    for (const listener of this.confirmedListeners) {
      listener(confirmed);
    }
  }

  get confirmedDraft(): Confirmed {
    return this.confirmed;
  }

  isDirty(): boolean {
    return !sameDraft(this.local, this.confirmed.draft) || this.inFlight !== null;
  }

  // Called with the editor's draft after every change.
  update(draft: Draft): void {
    this.local = draft;
    if (this.disposed) {
      return;
    }
    if (sameDraft(this.local, this.confirmed.draft)) {
      if (this.inFlight === null && this.snapshot.kind === "unsaved") {
        this.set({ kind: "saved" });
      }
      return;
    }
    this.scheduleCopy();
    if (this.snapshot.kind === "saved") {
      this.set({ kind: "unsaved" });
    }
    this.scheduleSave();
  }

  // Resolves once everything typed so far is on the server; rejects when it can't be.
  async flush(): Promise<{ revision: number }> {
    this.clearTimers();
    for (;;) {
      if (this.inFlight !== null) {
        await this.inFlight;
      }
      if (sameDraft(this.local, this.confirmed.draft)) {
        return { revision: this.confirmed.revision };
      }
      const failure = await this.saveOnce();
      if (failure !== null) {
        throw failure;
      }
    }
  }

  // A draft the server produced (restore, AI accept) joins the editor merged with local edits.
  adoptServer(remote: Confirmed): Draft {
    // Unedited, the editor's blank starter verse would merge in as a new section ahead of the server's.
    const merged = sameDraft(this.local, this.confirmed.draft)
      ? { draft: remote.draft, conflict_bar_ids: [] }
      : mergeDrafts(this.confirmed.draft, this.local, remote.draft);
    this.confirmed = remote;
    this.announce(remote);
    this.local = merged.draft;
    this.options.replaceDraft(merged.draft, merged.conflict_bar_ids);
    this.set({ revision: remote.revision, saved_at: new Date(this.clock.now()) });
    return merged.draft;
  }

  retryNow(): void {
    this.clearTimers();
    void this.saveOnce();
  }

  onlineAgain(): void {
    if (this.snapshot.kind === "offline") {
      this.retryNow();
    }
  }

  resume(): void {
    this.disposed = false;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    if (this.copyTimer !== null) {
      this.clock.clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private set(patch: Partial<SaveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearTimers(): void {
    for (const timer of [this.debounceTimer, this.maxWaitTimer, this.retryTimer]) {
      if (timer !== null) {
        this.clock.clearTimeout(timer);
      }
    }
    this.debounceTimer = null;
    this.maxWaitTimer = null;
    this.retryTimer = null;
  }

  private scheduleSave(): void {
    if (this.debounceTimer !== null) {
      this.clock.clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = this.clock.setTimeout(() => {
      this.debounceTimer = null;
      this.fire();
    }, SAVE_DEBOUNCE_MS);
    this.maxWaitTimer ??= this.clock.setTimeout(() => {
      this.maxWaitTimer = null;
      this.fire();
    }, SAVE_MAX_WAIT_MS);
  }

  private fire(): void {
    if (this.inFlight !== null) {
      return;
    }
    if (this.debounceTimer !== null) {
      this.clock.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      this.clock.clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
    void this.saveOnce();
  }

  private scheduleCopy(): void {
    if (this.copyTimer !== null) {
      return;
    }
    this.copyTimer = this.clock.setTimeout(() => {
      this.copyTimer = null;
      const local = this.local;
      if (!sameDraft(local, this.confirmed.draft)) {
        this.options.writeCopy({
          base_revision: this.confirmed.revision,
          base_draft: this.confirmed.draft,
          local_draft: local,
        });
      }
    }, COPY_THROTTLE_MS);
  }

  // One request; returns the error that stopped it, or null when it saved or merged.
  private saveOnce(): Promise<ApiError | null> {
    if (this.inFlight !== null) {
      return this.inFlight.then(() => null);
    }
    const draft = this.local;
    if (sameDraft(draft, this.confirmed.draft)) {
      return Promise.resolve(null);
    }
    let failure: ApiError | null = null;
    this.set({ kind: "saving", message: null });
    const base = this.confirmed.revision;
    this.inFlight = this.options
      .save(base, draft)
      .then((saved) => {
        this.confirmed = { draft, revision: saved.revision };
        this.announce(this.confirmed);
        this.retryAttempt = 0;
        const stillDirty = !sameDraft(this.local, draft);
        if (!stillDirty) {
          this.options.writeCopy(null);
        }
        this.set({
          kind: stillDirty ? "unsaved" : "saved",
          revision: saved.revision,
          saved_at: new Date(saved.draft_updated_at),
        });
      })
      .catch((error: unknown) => {
        failure = this.handleFailure(error, draft);
      })
      .finally(() => {
        this.inFlight = null;
        if (failure === null && !this.disposed && !sameDraft(this.local, this.confirmed.draft)) {
          this.scheduleSave();
        }
      });
    return this.inFlight.then(() => failure);
  }

  private handleFailure(error: unknown, sent: Draft): ApiError | null {
    if (!(error instanceof ApiError)) {
      throw error;
    }
    if (error.status === REVISION_CONFLICT && error.code === "revision_conflict") {
      const parsed = conflictProblem.safeParse(error.problem);
      if (parsed.success) {
        this.resolveConflict(parsed.data.current, sent);
        return null;
      }
    }
    if (error.status === BAD_REQUEST) {
      this.set({ kind: "error", message: describeLimit(error) });
      return error;
    }
    if (error.status === UNAUTHENTICATED) {
      this.set({
        kind: "error",
        message: "You're signed out. Sign in again; your lyrics are kept on this device.",
      });
      return error;
    }
    const offline = !this.options.isOnline();
    this.set({
      kind: offline ? "offline" : "error",
      message: offline ? null : "Couldn't save. Trying again shortly.",
    });
    if (!offline) {
      const delay =
        RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)] ?? 30_000;
      this.retryAttempt += 1;
      this.retryTimer = this.clock.setTimeout(() => {
        this.retryTimer = null;
        void this.saveOnce();
      }, delay);
    }
    return error;
  }

  // FR-SONG-06: a retried save that already landed is adopted; anything else merges three ways.
  private resolveConflict(current: { revision: number; draft: Draft }, sent: Draft): void {
    if (sameDraft(current.draft, sent)) {
      this.confirmed = { draft: current.draft, revision: current.revision };
      this.announce(this.confirmed);
      this.set({ revision: current.revision, kind: "unsaved" });
      return;
    }
    const merged = mergeDrafts(this.confirmed.draft, this.local, current.draft);
    this.confirmed = { draft: current.draft, revision: current.revision };
    this.announce(this.confirmed);
    this.local = merged.draft;
    this.options.replaceDraft(merged.draft, merged.conflict_bar_ids);
    this.set({ revision: current.revision, merged: true, kind: "unsaved" });
  }
}
