import { createHash } from "node:crypto";
import { expect } from "vitest";
import { Types } from "mongoose";
import { z } from "zod";
import {
  job as jobContract,
  STEM_NAMES,
  stemSplit,
  stemSplitCreated,
  type Job,
  type StemSplit,
  type StemSplitCreated,
} from "@barz/shared";
import type { AuthTestApp } from "./auth.harness.js";
import { uniqueWav } from "./beats.harness.js";
import type { Artist } from "./songs.harness.js";

export const STEM_DURATION_MS = 95_000;

const keyPair = z.object({ audio: z.string(), peaks: z.string() });
const splitBody = z.object({
  input_key: z.string(),
  max_duration_s: z.number(),
  outputs: z.object({ vocals: keyPair, drums: keyPair, bass: keyPair, other: keyPair }),
});
const mixdownBody = z.object({ input_keys: z.array(z.string()), output_key: z.string() });

async function stored(ctx: AuthTestApp, key: string, data: Buffer, mime: string, ext: string) {
  await ctx.core.storage.put(key, data);
  return {
    key,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    mime,
    ext,
  };
}

// Writes the four stems where the server asked, as the audio service does.
async function splitAnswer(ctx: AuthTestApp, body: unknown) {
  const request = splitBody.parse(body);
  const stems: Record<string, unknown> = {};
  for (const name of STEM_NAMES) {
    const keys = request.outputs[name];
    stems[name] = {
      audio: await stored(ctx, keys.audio, uniqueWav(), "audio/flac", "flac"),
      peaks: await stored(
        ctx,
        keys.peaks,
        Buffer.from(`{"peaks":"${name}"}`),
        "application/json",
        "json",
      ),
    };
  }
  return { model: "htdemucs", duration_ms: STEM_DURATION_MS, sample_rate: 48_000, stems };
}

async function mixdownAnswer(ctx: AuthTestApp, body: unknown) {
  const request = mixdownBody.parse(body);
  return {
    output: await stored(ctx, request.output_key, uniqueWav(), "audio/flac", "flac"),
    duration_ms: STEM_DURATION_MS,
    gain_db: -1.5,
  };
}

// Standing answers for both stems calls; the flow study reuses the analysis fakes.
export function installStemFakes(ctx: AuthTestApp): void {
  ctx.fakes.audio.always("/v1/stems/split", (body: unknown) => splitAnswer(ctx, body));
  ctx.fakes.audio.always("/v1/stems/mixdown", (body: unknown) => mixdownAnswer(ctx, body));
}

export function splitUploadOf(
  artist: Artist,
  fields: Readonly<Record<string, string>> = {},
  name = "Raat Ka Safar.wav",
) {
  return artist.browser.postFile("/stem-splits", uniqueWav(), name, "audio/wav", fields);
}

export async function uploadSplit(artist: Artist, title?: string): Promise<StemSplitCreated> {
  const response = await splitUploadOf(artist, title === undefined ? {} : { title });
  expect(response.status).toBe(201);
  return stemSplitCreated.parse(response.body);
}

export async function getSplit(artist: Artist, splitId: string): Promise<StemSplit> {
  const response = await artist.browser.get(`/stem-splits/${splitId}`);
  expect(response.status).toBe(200);
  return stemSplit.parse(response.body);
}

export async function getJob(artist: Artist, jobId: string): Promise<Job> {
  const response = await artist.browser.get(`/jobs/${jobId}`);
  expect(response.status).toBe(200);
  return jobContract.parse(response.body);
}

export function stemFileIds(split: StemSplit): string[] {
  const stems = split.stems;
  return stems === null
    ? []
    : STEM_NAMES.flatMap((name) => [stems[name].file_id, stems[name].peaks_file_id]);
}

export async function storageKeyOf(ctx: AuthTestApp, fileId: string): Promise<string | null> {
  const file = await ctx.db.collection("files").findOne({ _id: new Types.ObjectId(fileId) });
  return file === null ? null : z.string().parse(file.storage_key);
}
