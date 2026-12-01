import mongoose, { Types, type Connection } from "mongoose";
import { toObjectIdOrNull, toOwnerObjectId } from "../../core/db/ids.js";
import { analysisModel } from "./analysis.model.js";
import type { SubjectKind } from "./subjects.js";

const KEEP_READY = 3;
const ACTIVE = ["queued", "running"] as const;

export type RunStatus = "queued" | "running" | "ready" | "failed" | "cancelled";

export interface AnalysisRecord {
  id: string;
  subject: { kind: SubjectKind; id: string };
  status: RunStatus;
  job_id: string | null;
  progress: { stage: string; percent: number } | null;
  rerun_requested: boolean;
  analyzer_version: string | null;
  inputs: Record<string, unknown>;
  beat: Record<string, unknown> | null;
  duration_ms: number | null;
  data_file_id: string | null;
  error: { code: string; message: string } | null;
  created_at: Date;
  completed_at: Date | null;
  take: Record<string, unknown> | null;
  requested_stages: string[];
  beat_wait_count: number;
  stage_data: Record<string, unknown> | null;
  feedback: Record<string, unknown> | null;
}

interface AnalysisRow {
  _id: Types.ObjectId;
  subject: { kind: SubjectKind; id: Types.ObjectId };
  status: RunStatus;
  job_id: Types.ObjectId | null;
  progress: { stage: string; percent: number } | null;
  rerun_requested: boolean;
  analyzer_version: string | null;
  inputs: Record<string, unknown>;
  beat: Record<string, unknown> | null;
  duration_ms: number | null;
  data_file_id: Types.ObjectId | null;
  error: { code: string; message: string } | null;
  created_at: Date;
  completed_at: Date | null;
  take: Record<string, unknown> | null;
  requested_stages?: string[];
  beat_wait_count?: number;
  stage_data?: Record<string, unknown> | null;
  feedback?: Record<string, unknown> | null;
}

const FIELDS = {
  subject: 1,
  status: 1,
  job_id: 1,
  progress: 1,
  rerun_requested: 1,
  analyzer_version: 1,
  inputs: 1,
  beat: 1,
  duration_ms: 1,
  data_file_id: 1,
  error: 1,
  created_at: 1,
  completed_at: 1,
  take: 1,
  requested_stages: 1,
  beat_wait_count: 1,
  stage_data: 1,
  feedback: 1,
} as const;

function toRecord(row: AnalysisRow): AnalysisRecord {
  return {
    ...row,
    id: row._id.toHexString(),
    subject: { kind: row.subject.kind, id: row.subject.id.toHexString() },
    job_id: row.job_id?.toHexString() ?? null,
    data_file_id: row.data_file_id?.toHexString() ?? null,
    requested_stages: row.requested_stages ?? [],
    beat_wait_count: row.beat_wait_count ?? 0,
    stage_data: row.stage_data ?? null,
    feedback: row.feedback ?? null,
  };
}

export function createAnalysisRepository(db: Connection) {
  const analyses = analysisModel(db);

  function subjectFilter(ownerId: string, kind: SubjectKind, subjectId: string) {
    return {
      owner_id: toOwnerObjectId(ownerId),
      "subject.kind": kind,
      "subject.id": toOwnerObjectId(subjectId),
    };
  }

  function byId(ownerId: string, analysisId: string) {
    return { _id: new Types.ObjectId(analysisId), owner_id: toOwnerObjectId(ownerId) };
  }

  return {
    async createQueued(
      ownerId: string,
      kind: SubjectKind,
      subjectId: string,
      inputs: Record<string, unknown>,
      now: Date,
      extra: { song_id?: string; stages?: string[] } = {},
    ): Promise<AnalysisRecord> {
      const doc = await new analyses({
        owner_id: toOwnerObjectId(ownerId),
        subject: { kind, id: toOwnerObjectId(subjectId) },
        song_id: extra.song_id === undefined ? null : toOwnerObjectId(extra.song_id),
        requested_stages: extra.stages ?? [],
        status: "queued",
        inputs,
        created_at: now,
        updated_at: now,
      }).save();
      return toRecord(doc.toObject<AnalysisRow>());
    },

    async find(ownerId: string, analysisId: string): Promise<AnalysisRecord | null> {
      const id = toObjectIdOrNull(analysisId);
      if (id === null) {
        return null;
      }
      const row = await analyses
        .findOne({ _id: id, owner_id: toOwnerObjectId(ownerId) }, FIELDS)
        .lean<AnalysisRow>();
      return row === null ? null : toRecord(row);
    },

    async findActive(ownerId: string, kind: SubjectKind, subjectId: string) {
      const row = await analyses
        .findOne(
          {
            ...subjectFilter(ownerId, kind, subjectId),
            status: mongoose.trusted({ $in: [...ACTIVE] }),
          },
          FIELDS,
        )
        .sort({ created_at: -1, _id: -1 })
        .lean<AnalysisRow>();
      return row === null ? null : toRecord(row);
    },

    async findLatestReady(ownerId: string, kind: SubjectKind, subjectId: string) {
      const row = await analyses
        .findOne({ ...subjectFilter(ownerId, kind, subjectId), status: "ready" }, FIELDS)
        .sort({ created_at: -1, _id: -1 })
        .lean<AnalysisRow>();
      return row === null ? null : toRecord(row);
    },

    async findLatest(ownerId: string, kind: SubjectKind, subjectId: string) {
      const row = await analyses
        .findOne(subjectFilter(ownerId, kind, subjectId), FIELDS)
        .sort({ created_at: -1, _id: -1 })
        .lean<AnalysisRow>();
      return row === null ? null : toRecord(row);
    },

    async setJob(ownerId: string, analysisId: string, jobId: string): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: { job_id: new Types.ObjectId(jobId) },
      });
    },

    async setFeedback(
      ownerId: string,
      analysisId: string,
      feedback: Record<string, unknown>,
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), { $set: { feedback } });
    },

    async mergeStages(
      ownerId: string,
      analysisId: string,
      stages: readonly string[],
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $addToSet: { requested_stages: mongoose.trusted({ $each: [...stages] }) },
      });
    },

    async countBeatWait(ownerId: string, analysisId: string): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $inc: { beat_wait_count: 1 },
        $set: { status: "running", progress: { stage: "waiting_for_beat", percent: 0 } },
      });
    },

    async setProgress(
      ownerId: string,
      analysisId: string,
      stage: string,
      percent: number,
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: { progress: { stage, percent } },
      });
    },

    async saveTake(
      ownerId: string,
      analysisId: string,
      result: {
        take: Record<string, unknown>;
        stage_data: Record<string, unknown>;
        analyzer_version: string;
        params_hash: string;
        duration_ms: number;
        data_file_id: string;
        inputs: Record<string, unknown>;
      },
      now: Date,
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: {
          status: "ready",
          take: result.take,
          stage_data: result.stage_data,
          analyzer_version: result.analyzer_version,
          params_hash: result.params_hash,
          duration_ms: result.duration_ms,
          data_file_id: new Types.ObjectId(result.data_file_id),
          inputs: result.inputs,
          progress: null,
          error: null,
          completed_at: now,
          updated_at: now,
        },
      });
    },

    // Delivery summaries of the newest ready, lyric-aligned analyses of main takes, one per take.
    async recentMainDeliveries(ownerId: string, takes: number) {
      const rows = await analyses
        .find(
          {
            owner_id: toOwnerObjectId(ownerId),
            "subject.kind": "take",
            status: "ready",
            "inputs.role": "main",
            "take.alignment.method": "ctc",
          },
          { subject: 1, "take.summary": 1 },
        )
        .sort({ created_at: -1, _id: -1 })
        .limit(takes * KEEP_READY)
        .lean<{ subject: { id: Types.ObjectId }; take: { summary: unknown } }[]>();
      const seen = new Set<string>();
      return rows
        .filter((row) => {
          const id = row.subject.id.toHexString();
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .slice(0, takes)
        .map((row) => row.take.summary);
    },

    async latestReadyForSubjects(
      ownerId: string,
      kind: SubjectKind,
      subjectIds: readonly string[],
    ) {
      const rows = await analyses
        .find(
          {
            owner_id: toOwnerObjectId(ownerId),
            "subject.kind": kind,
            "subject.id": mongoose.trusted({ $in: subjectIds.map((id) => toOwnerObjectId(id)) }),
            status: "ready",
          },
          FIELDS,
        )
        .sort({ created_at: -1, _id: -1 })
        .lean<AnalysisRow[]>();
      const latest = new Map<string, AnalysisRecord>();
      for (const row of rows) {
        const record = toRecord(row);
        if (!latest.has(record.subject.id)) {
          latest.set(record.subject.id, record);
        }
      }
      return latest;
    },

    async requestRerun(ownerId: string, analysisId: string): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), { $set: { rerun_requested: true } });
    },

    async markRunning(ownerId: string, analysisId: string, now: Date): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: {
          status: "running",
          started_at: now,
          progress: { stage: "analyze", percent: 0 },
          updated_at: now,
        },
      });
    },

    async saveBeat(
      ownerId: string,
      analysisId: string,
      result: {
        beat: Record<string, unknown>;
        analyzer_version: string;
        params_hash: string;
        duration_ms: number;
        data_file_id: string;
        inputs: Record<string, unknown>;
      },
      now: Date,
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: {
          status: "ready",
          beat: result.beat,
          analyzer_version: result.analyzer_version,
          params_hash: result.params_hash,
          duration_ms: result.duration_ms,
          data_file_id: new Types.ObjectId(result.data_file_id),
          inputs: result.inputs,
          progress: null,
          error: null,
          completed_at: now,
          updated_at: now,
        },
      });
    },

    async markEnded(
      ownerId: string,
      analysisId: string,
      status: "failed" | "cancelled",
      error: { code: string; message: string } | null,
      now: Date,
    ): Promise<void> {
      await analyses.updateOne(byId(ownerId, analysisId), {
        $set: { status, error, progress: null, completed_at: now, updated_at: now },
      });
    },

    // Keeps the newest ready results; returns the data files of the ones removed.
    async prune(ownerId: string, kind: SubjectKind, subjectId: string): Promise<string[]> {
      const old = await analyses
        .find({ ...subjectFilter(ownerId, kind, subjectId), status: "ready" }, { data_file_id: 1 })
        .sort({ created_at: -1, _id: -1 })
        .skip(KEEP_READY)
        .lean<{ _id: Types.ObjectId; data_file_id: Types.ObjectId | null }[]>();
      if (old.length === 0) {
        return [];
      }
      await analyses.deleteMany({ _id: mongoose.trusted({ $in: old.map((row) => row._id) }) });
      // A re-timed take analysis shares its data file with the run it re-timed; keep the files
      // a remaining analysis still points at.
      const kept = await analyses.distinct("data_file_id", subjectFilter(ownerId, kind, subjectId));
      const inUse = new Set(kept.map((id) => String(id)));
      const freed = old.flatMap((row) =>
        row.data_file_id === null ? [] : [row.data_file_id.toHexString()],
      );
      return [...new Set(freed)].filter((id) => !inUse.has(id));
    },

    async deleteForSubject(
      ownerId: string,
      kind: SubjectKind,
      subjectId: string,
    ): Promise<string[]> {
      const filter = subjectFilter(ownerId, kind, subjectId);
      const rows = await analyses
        .find(filter, { data_file_id: 1 })
        .lean<{ data_file_id: Types.ObjectId | null }[]>();
      await analyses.deleteMany(filter);
      const ids = rows.flatMap((row) =>
        row.data_file_id === null ? [] : [row.data_file_id.toHexString()],
      );
      return [...new Set(ids)];
    },

    async deleteAllForUser(ownerId: string): Promise<void> {
      await analyses.deleteMany({ owner_id: toOwnerObjectId(ownerId) });
    },
  };
}

export type AnalysisRepository = ReturnType<typeof createAnalysisRepository>;
