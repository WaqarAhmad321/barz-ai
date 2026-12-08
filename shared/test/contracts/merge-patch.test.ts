import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { beatPatch } from "../../src/contracts/beats.js";
import { REORDERABLE_STAGES, mixPatch, renderPatch, trackPatch } from "../../src/contracts/mix.js";
import { profilePatch } from "../../src/contracts/profile.js";
import { takePatch } from "../../src/contracts/recordings.js";
import { songPatchRequest, versionPatchRequest } from "../../src/contracts/songs.js";

interface NullRules {
  name: string;
  schema: z.ZodType;
  clearable: unknown[];
  required: unknown[];
}

const RULES: NullRules[] = [
  {
    name: "song",
    schema: songPatchRequest,
    clearable: [
      { beat_id: null },
      { brief: { theme: null } },
      { brief: { moods: null } },
      { brief: { tone: null, story: null, notes: null } },
      { brief: { bpm_min: null, bpm_max: null } },
    ],
    required: [
      { title: null },
      { status: null },
      { archived: null },
      { brief: null },
      { brief: { language_mix: null } },
      { brief: { language_mix: { languages: null } } },
    ],
  },
  {
    name: "version",
    schema: versionPatchRequest,
    clearable: [{ name: null }],
    required: [{ name: 1 }],
  },
  {
    name: "profile",
    schema: profilePatch,
    clearable: [
      { bio: null },
      { genres: null },
      { custom_genres: null },
      { languages: null },
      { custom_languages: null },
    ],
    required: [{ artist_name: null }],
  },
  {
    name: "beat",
    schema: beatPatch,
    clearable: [
      { producer: null },
      { license_note: null },
      { notes: null },
      { moods: null },
      { genres: null },
      { custom_tags: null },
      { bpm_confirmed: null },
      { key_confirmed: null },
    ],
    required: [{ title: null }, { downbeat_shift: null }, { archived: null }],
  },
  {
    name: "take",
    schema: takePatch,
    clearable: [{ notes: null }, { lyric_scope: null }, { beat_id: null }],
    required: [
      { name: null },
      { role: null },
      { is_best: null },
      { nudge_ms: null },
      { lyric_version_id: null },
    ],
  },
  {
    name: "mix",
    schema: mixPatch,
    clearable: [],
    required: [
      { style: null },
      { beat: null },
      { beat: { duck: { mode: null } } },
      { buses: { reverb: { size: null } } },
      { buses: { reverb: { duck_db: null } } },
      { buses: { delay: { slap_ms: null } } },
      { master: { lufs: null } },
    ],
  },
  {
    name: "track",
    schema: trackPatch,
    clearable: [
      { clip: null },
      { preset: null },
      { overrides: { hum: null } },
      { overrides: { hum: { depth_db: null } } },
      { overrides: { color: { low_pass_hz: null } } },
      { overrides: { multiband: null } },
      { overrides: { rider: { range_db: null } } },
      { stage_order: null },
      { sends: { reverb_db: null } },
    ],
    required: [{ gain_trim_db: null }, { mute: null }, { pan: null }, { macros: { punch: null } }],
  },
  {
    name: "render",
    schema: renderPatch,
    clearable: [],
    required: [{ keep: null }],
  },
];

describe("merge-patch null rules", () => {
  for (const rule of RULES) {
    it.each(rule.clearable.map((patch) => [JSON.stringify(patch), patch] as const))(
      `${rule.name}: %s clears`,
      (_, patch) => {
        expect(rule.schema.safeParse(patch).success).toBe(true);
      },
    );

    it.each(rule.required.map((patch) => [JSON.stringify(patch), patch] as const))(
      `${rule.name}: %s is refused`,
      (_, patch) => {
        expect(rule.schema.safeParse(patch).success).toBe(false);
      },
    );
  }

  it("an absent field leaves everything unchanged", () => {
    for (const rule of RULES) {
      expect(rule.schema.parse({}), rule.name).toEqual({});
    }
  });

  it("a bus patch carries only what it names, never a default for the newer bus settings", () => {
    expect(mixPatch.parse({ buses: { reverb: { size: 0.5 } } })).toEqual({
      buses: { reverb: { size: 0.5 } },
    });
  });

  it("a stage order is a permutation of the reorderable stages", () => {
    const moved = ["saturation", ...REORDERABLE_STAGES.filter((stage) => stage !== "saturation")];
    expect(trackPatch.parse({ stage_order: moved })).toEqual({ stage_order: moved });
    for (const order of [
      REORDERABLE_STAGES.slice(1),
      [...REORDERABLE_STAGES.slice(1), "compressor"],
      [...REORDERABLE_STAGES.slice(1), "gate"],
      [...REORDERABLE_STAGES, "double"],
    ]) {
      expect(trackPatch.safeParse({ stage_order: order }).success, order.join(",")).toBe(false);
    }
  });

  it("the off value for color filters is a string, so null stays free to clear", () => {
    expect(trackPatch.parse({ overrides: { color: { low_pass_hz: "off" } } })).toEqual({
      overrides: { color: { low_pass_hz: "off" } },
    });
  });
});
