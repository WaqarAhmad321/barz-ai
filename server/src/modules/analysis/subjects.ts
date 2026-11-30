import type { CoreServices } from "../../app.js";

export type SubjectKind = "beat" | "take";

export interface SubjectFiles {
  readonly original_id: string;
  readonly processing_id: string | null;
}

export interface LoadedSubject {
  readonly files: SubjectFiles;
  readonly status: "processing" | "ready" | "failed" | "deleting";
  // Beat hints, read when a beat analysis starts so queued changes collapse into one run.
  readonly hints: { readonly bpm: number | null; readonly downbeat_shift: number } | null;
}

export interface IngestApplied {
  readonly files: { processing_id: string; sync_id: string; stream_id: string; peaks_id: string };
  readonly duration_ms: number;
  readonly original: {
    format: string;
    codec: string;
    sample_rate_hz: number;
    channels: number;
    bit_depth: number | null;
  };
}

export interface BeatSummary {
  // A run given the artist's BPM as a hint reports that BPM back; it isn't a detection.
  readonly tempo_source: "detected" | "hint";
  readonly bpm_detected: number;
  readonly bpm_confidence: number;
  readonly key_detected: { pitch_class: number; mode: "major" | "minor"; confidence: number };
  readonly energy_mean: number;
}

export type SubjectAnalysisStatus = "pending" | "running" | "ready" | "failed";

// What a module that owns audio gives analysis: analysis never imports beats or recordings.
export interface AudioSubjectAdapter {
  load(userId: string, id: string): Promise<LoadedSubject | null>;
  applyIngest(userId: string, id: string, applied: IngestApplied): Promise<void>;
  markIngestFailed(userId: string, id: string, code: string): Promise<void>;
  setAnalysisStatus(userId: string, id: string, status: SubjectAnalysisStatus): Promise<void>;
  applyBeatAnalysis?(userId: string, id: string, summary: BeatSummary): Promise<void>;
}

const registries = new WeakMap<CoreServices, Map<SubjectKind, AudioSubjectAdapter>>();

function registryOf(core: CoreServices): Map<SubjectKind, AudioSubjectAdapter> {
  let registry = registries.get(core);
  if (registry === undefined) {
    registry = new Map();
    registries.set(core, registry);
  }
  return registry;
}

export function registerAudioSubject(
  core: CoreServices,
  kind: SubjectKind,
  adapter: AudioSubjectAdapter,
): void {
  const registry = registryOf(core);
  if (registry.has(kind)) {
    throw new Error(`An audio subject adapter for ${kind} is already registered.`);
  }
  registry.set(kind, adapter);
}

export function subjectAdapter(core: CoreServices, kind: SubjectKind): AudioSubjectAdapter | null {
  return registryOf(core).get(kind) ?? null;
}
