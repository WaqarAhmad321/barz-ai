import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { AuthTestApp } from "./auth.harness.js";

// Responses recorded from the real audio service, parsed again by the server's mirrors.
function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../fixtures/dsp/${name}.json`, import.meta.url), "utf8"),
  ) as unknown;
}

const presets = z
  .object({
    default_presets: z.record(z.string(), z.record(z.string(), z.string())),
    presets: z.array(
      z.object({
        id: z.string(),
        macro_defaults: z.record(z.string(), z.record(z.string(), z.number())),
      }),
    ),
  })
  .parse(fixture("presets"));

const planTemplate = z.looseObject({ actions: z.array(z.unknown()) });
const PLAN_PLAIN = planTemplate.parse(fixture("plan-plain"));
const PLAN_AUTO = planTemplate.parse(fixture("plan-auto"));

const trackRequest = z.object({
  kind: z.literal("track"),
  style: z.string(),
  role: z.enum(["main", "double", "adlib"]),
  preset: z.string().nullable(),
  macros: z.record(z.string(), z.number()),
  analysis: z.unknown(),
  slot: z.object({ index: z.number(), count: z.number() }),
});

const DOUBLE_PAN = 60;
const ADLIB_PAN = 45;

function defaultPan(role: string, slot: { index: number; count: number }): number {
  if (role === "double" && slot.count > 1) return slot.index % 2 === 0 ? -DOUBLE_PAN : DOUBLE_PAN;
  if (role === "adlib") return slot.index % 2 === 0 ? -ADLIB_PAN : ADLIB_PAN;
  return 0;
}

// A track plan worked out from the request: the effective preset and macros, a hash that
// changes with every input, and actions only when an analysis was sent.
function trackPlan(body: unknown) {
  const request = trackRequest.parse(body);
  const preset =
    request.preset ?? presets.default_presets[request.style]?.[request.role] ?? "clean";
  const defaults =
    presets.presets.find((entry) => entry.id === preset)?.macro_defaults[request.role] ?? {};
  const template = request.analysis === null ? PLAN_PLAIN : PLAN_AUTO;
  return {
    ...template,
    preset,
    macros: { ...defaults, ...request.macros },
    plan_hash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
    default_pan: defaultPan(request.role, request.slot),
  };
}

const VERSION = z.object({ dsp_version: z.string() }).parse(fixture("version")).dsp_version;
const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const planKind = z.object({ kind: z.enum(["track", "mix", "master"]) });
const masterSettings = z.looseObject({});

function plan(body: unknown) {
  const { kind } = planKind.parse(body);
  if (kind === "track") return trackPlan(body);
  if (kind === "mix") {
    const { plan: mixPlan } = z.object({ plan: z.record(z.string(), z.unknown()) }).parse(body);
    return { kind, dsp_version: VERSION, plan: mixPlan, plan_hash: hashOf(mixPlan) };
  }
  const { settings } = z.object({ settings: masterSettings }).parse(body);
  return { kind, dsp_version: VERSION, plan: settings, plan_hash: hashOf(settings) };
}

async function written(ctx: AuthTestApp, key: string) {
  const data = Buffer.from(`fake render ${key}`);
  await ctx.core.storage.put(key, data);
  return { key, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
}

const rangeOf = z.object({ start_ms: z.number(), end_ms: z.number() }).nullable();

async function chain(ctx: AuthTestApp, body: unknown) {
  const request = z
    .object({
      variant: z.string(),
      range: rangeOf,
      plan_hash: z.string(),
      output: z.object({ audio_key: z.string(), peaks_key: z.string() }),
    })
    .parse(body);
  const golden = z.looseObject({ duration_ms: z.number() }).parse(fixture("chain"));
  return {
    ...golden,
    plan_hash: request.plan_hash,
    variant: request.variant,
    start_ms: request.range?.start_ms ?? 0,
    duration_ms:
      request.range === null ? golden.duration_ms : request.range.end_ms - request.range.start_ms,
    outputs: [
      await written(ctx, request.output.audio_key),
      await written(ctx, request.output.peaks_key),
    ],
  };
}

const MIX_AUTO_GAIN_DB = 2.19;

async function mix(ctx: AuthTestApp, body: unknown) {
  const request = z
    .object({
      plan_hash: z.string(),
      plan: z.object({
        variant: z.string(),
        range: rangeOf,
        tracks: z.array(z.object({ id: z.string() })),
        beat: z.object({ key: z.string().nullable() }),
      }),
      output: z.object({
        audio_key: z.string(),
        listen_key: z.string().nullable(),
        peaks_key: z.string(),
      }),
    })
    .parse(body);
  const golden = z.looseObject({ duration_ms: z.number() }).parse(fixture("mix"));
  const { plan: mixPlan, output } = request;
  const outputs = [await written(ctx, output.audio_key)];
  if (output.listen_key !== null) outputs.push(await written(ctx, output.listen_key));
  outputs.push(await written(ctx, output.peaks_key));
  return {
    ...golden,
    plan_hash: request.plan_hash,
    variant: mixPlan.variant,
    start_ms: mixPlan.range?.start_ms ?? 0,
    duration_ms:
      mixPlan.range === null ? golden.duration_ms : mixPlan.range.end_ms - mixPlan.range.start_ms,
    beat_gain_db: mixPlan.beat.key === null ? null : 15.167,
    track_gains: mixPlan.tracks.map((track) => ({
      track_id: track.id,
      auto_gain_db: MIX_AUTO_GAIN_DB,
      effective_gain_db: MIX_AUTO_GAIN_DB,
      over_beat_lu: 2,
      silent: false,
    })),
    staging: {
      basis: hashOf(mixPlan.tracks),
      beat_gain_db: mixPlan.beat.key === null ? null : 15.167,
      vocal_active_db: -20,
      main_active_db: -20,
      tracks: mixPlan.tracks.map((track) => ({
        track_id: track.id,
        auto_gain_db: MIX_AUTO_GAIN_DB,
        over_beat_unity_lu: 0,
      })),
    },
    outputs,
  };
}

async function master(ctx: AuthTestApp, body: unknown) {
  const request = z
    .object({
      plan_hash: z.string(),
      plan: z.object({ target_lufs: z.number(), ceiling_dbtp: z.number() }),
      output: z.object({
        wav_key: z.string(),
        mp3_key: z.string().nullable(),
        peaks_key: z.string(),
      }),
    })
    .parse(body);
  const golden = z.looseObject({ master_result: z.looseObject({}) }).parse(fixture("master"));
  const outputs = [await written(ctx, request.output.wav_key)];
  if (request.output.mp3_key !== null) outputs.push(await written(ctx, request.output.mp3_key));
  outputs.push(await written(ctx, request.output.peaks_key));
  return {
    ...golden,
    plan_hash: request.plan_hash,
    master_result: {
      ...golden.master_result,
      target_lufs: request.plan.target_lufs,
      ceiling_dbtp: request.plan.ceiling_dbtp,
      achieved_lufs: request.plan.target_lufs,
    },
    mp3: request.output.mp3_key === null ? null : { true_peak_dbtp: -1.1, trim_db: 0, encodes: 1 },
    outputs,
  };
}

// Standing answers for every /v1/dsp call, worked out from each request.
export function installMixFakes(ctx: AuthTestApp): void {
  ctx.fakes.audio.always("/v1/dsp/presets", fixture("presets"));
  ctx.fakes.audio.always("/v1/dsp/version", fixture("version"));
  ctx.fakes.audio.always("/v1/dsp/plan", plan);
  ctx.fakes.audio.always("/v1/dsp/chain", (body: unknown) => chain(ctx, body));
  ctx.fakes.audio.always("/v1/dsp/mix", (body: unknown) => mix(ctx, body));
  ctx.fakes.audio.always("/v1/dsp/master", (body: unknown) => master(ctx, body));
}
