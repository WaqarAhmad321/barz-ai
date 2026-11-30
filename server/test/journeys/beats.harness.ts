import { createHash } from "node:crypto";
import { expect } from "vitest";
import { z } from "zod";
import { beatDetail, beatUploaded, type BeatDetail, type BeatUploaded } from "@barz/shared";
import { wavBytes } from "../support/fixtures.js";
import { installTakeAnalysisFakes } from "./analysis.harness.js";
import type { AuthTestApp } from "./auth.harness.js";
import type { Artist } from "./songs.harness.js";

const ingestBody = z.object({
  outputs: z.object({
    processing: z.string(),
    sync: z.string(),
    stream: z.string(),
    peaks: z.string(),
  }),
});
const beatBody = z.object({
  analysis_id: z.string(),
  input_key: z.string(),
  outputs: z.object({ data: z.string() }),
  hints: z.object({ bpm: z.number().nullable() }),
});

async function stored(ctx: AuthTestApp, key: string, ext: string, mime: string) {
  const data = Buffer.from(`fake ${key}`);
  await ctx.core.storage.put(key, data);
  return {
    key,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    mime,
    ext,
  };
}

const SECOND_MS = 1000;
let uploads = 0;

// Every upload gets bytes of its own, so no two collide as duplicates.
export function uniqueWav(): Buffer {
  uploads += 1;
  return wavBytes(2048 + uploads * 2);
}

const bpmByBeat = new Map<string, number>();
const DEFAULT_BPM = 92;

async function ingestAnswer(ctx: AuthTestApp, body: unknown, durationMs: number) {
  const { outputs } = ingestBody.parse(body);
  const copy = { sample_rate: 48_000, channels: 2, bit_depth: 16 };
  return {
    analyzer_version: "1.0.0",
    duration_ms: durationMs,
    frames: 48 * durationMs,
    sample_rate: 48_000,
    channels: 2,
    original: {
      container: "wav",
      codec: "pcm_s16le",
      sample_rate: 44_100,
      channels: 1,
      bit_depth: 16,
      lossless: true,
    },
    processing: { ...(await stored(ctx, outputs.processing, "flac", "audio/flac")), ...copy },
    sync: null,
    stream: await stored(ctx, outputs.stream, "m4a", "audio/mp4"),
    peaks: await stored(ctx, outputs.peaks, "json", "application/json"),
    warnings: [],
  };
}

// The beat whose processing copy is at this key, found the way the server stores it.
async function beatIdForKey(ctx: AuthTestApp, key: string): Promise<string | null> {
  const file = await ctx.db
    .collection("files")
    .findOne({ storage_key: key }, { projection: { _id: 1 } });
  const beat =
    file === null
      ? null
      : await ctx.db
          .collection("beats")
          .findOne({ "files.processing_id": file._id }, { projection: { _id: 1 } });
  return beat === null ? null : beat._id.toHexString();
}

async function beatAnswer(ctx: AuthTestApp, body: unknown) {
  const request = beatBody.parse(body);
  const beatId = await beatIdForKey(ctx, request.input_key);
  const bpm =
    request.hints.bpm ?? (beatId === null ? undefined : bpmByBeat.get(beatId)) ?? DEFAULT_BPM;
  const period = 60_000 / bpm;
  const beats = Array.from({ length: 16 }, (_, index) => Math.round(index * period));
  return {
    analysis_id: request.analysis_id,
    analyzer_version: "1.0.0",
    params_hash: "a".repeat(64),
    duration_ms: 95_000,
    tempo: {
      bpm,
      confidence: 0.84,
      candidates: [
        { bpm, score: 0.84 },
        { bpm: bpm * 2, score: 0.4 },
      ],
      source: request.hints.bpm === null ? "detected" : "hint",
    },
    grid: {
      beats_ms: beats,
      downbeats_ms: beats.filter((_, index) => index % 4 === 0),
      measure_count: 4,
      pickup_beats: 0,
      beat_period_ms: period,
      constant_tempo: true,
      drift_ms: 2,
      downbeat_confidence: 0.7,
      downbeat_shift: 0,
    },
    key: {
      pitch_class: 9,
      mode: "minor",
      name: "A minor",
      camelot: "8A",
      confidence: 0.66,
      runner_up: { pitch_class: 0, mode: "major", name: "C major", camelot: "8B" },
    },
    loudness: { integrated_lufs: -9.5, true_peak_dbtp: -0.8, sample_peak_dbfs: -1, lra_lu: 5 },
    energy: { per_measure: [0.5, 0.6, 0.7, 0.6], mean: 0.6 },
    vocal_band_density: [0.4, 0.4, 0.5, 0.5],
    sections: [{ start_measure: 1, end_measure: 4, group: "A", energy_level: "mid", hint: null }],
    data_file: await stored(ctx, request.outputs.data, "json", "application/json"),
  };
}

// Standing answers for ingest, beat and take analysis, worked out from each request, so queued jobs
// from any test get a sensible answer in any order. One-off failures go through respond().
export function installAudioFakes(ctx: AuthTestApp, durationMs = 95 * SECOND_MS): void {
  ctx.fakes.audio.always("/v1/ingest/audio", (body: unknown) =>
    ingestAnswer(ctx, body, durationMs),
  );
  ctx.fakes.audio.always("/v1/analyze/beat", (body: unknown) => beatAnswer(ctx, body));
  installTakeAnalysisFakes(ctx);
}

export async function uploadBeat(artist: Artist, name = "Night Drive.wav"): Promise<BeatUploaded> {
  const response = await artist.browser.postFile("/beats", uniqueWav(), name, "audio/wav");
  expect(response.status).toBe(201);
  return beatUploaded.parse(response.body);
}

// Uploads a beat and runs its ingest and analysis jobs to the end.
export async function readyBeat(
  ctx: AuthTestApp,
  artist: Artist,
  detectedBpm = DEFAULT_BPM,
): Promise<BeatDetail> {
  const uploaded = await uploadBeat(artist);
  bpmByBeat.set(uploaded.id, detectedBpm);
  await ctx.core.jobs.runUntilIdle();
  return getBeat(artist, uploaded.id);
}

export async function getBeat(artist: Artist, beatId: string): Promise<BeatDetail> {
  const response = await artist.browser.get(`/beats/${beatId}`);
  expect(response.status).toBe(200);
  return beatDetail.parse(response.body);
}
