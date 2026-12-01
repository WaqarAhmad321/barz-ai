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

export function installMixFakes(ctx: AuthTestApp): void {
  ctx.fakes.audio.always("/v1/dsp/presets", fixture("presets"));
  ctx.fakes.audio.always("/v1/dsp/version", fixture("version"));
  ctx.fakes.audio.always("/v1/dsp/plan", (body: unknown) => trackPlan(body));
}
