import { expect } from "vitest";
import { takeCreated, type TakeCreated } from "@barz/shared";
import type { ApiResponse } from "./auth.harness.js";
import { uniqueWav } from "./beats.harness.js";
import type { Artist } from "./songs.harness.js";

export interface TakeOptions {
  readonly beatId?: string | null;
  readonly role?: "main" | "double" | "adlib";
  readonly key?: string;
  readonly timingHint?: "starts_with_beat" | "contains_beat" | "no_beat";
  readonly draftRevision?: number;
}

export function uploadedMetadata(options: TakeOptions = {}): string {
  return JSON.stringify({
    source: "uploaded",
    beat_id: options.timingHint === "no_beat" ? null : (options.beatId ?? null),
    role: options.role ?? "main",
    timing_hint: options.timingHint ?? "starts_with_beat",
    ...(options.draftRevision === undefined ? {} : { draft_revision: options.draftRevision }),
  });
}

export function recordedMetadata(options: TakeOptions = {}): string {
  return JSON.stringify({
    source: "recorded",
    beat_id: options.beatId ?? null,
    role: options.role ?? "main",
    ...(options.draftRevision === undefined ? {} : { draft_revision: options.draftRevision }),
    timing: {
      beat_anchor_ms: 2667,
      latency_ms: 38,
      latency_source: "calibrated",
      start_measure: 2,
    },
    capture: {
      browser_family: "chrome",
      context_sample_rate_hz: 48_000,
      input_kind: "usb",
      applied: {
        echo_cancellation: false,
        noise_suppression: false,
        auto_gain_control: false,
        channel_count: 1,
      },
      count_in_measures: 1,
      click: true,
    },
  });
}

export async function postTake(
  artist: Artist,
  songId: string,
  metadata: string,
  key?: string,
): Promise<ApiResponse> {
  return artist.browser.postFile(
    `/songs/${songId}/takes`,
    uniqueWav(),
    "take.wav",
    "audio/wav",
    { metadata },
    key === undefined ? {} : { "Idempotency-Key": key },
  );
}

export async function uploadTake(
  artist: Artist,
  songId: string,
  options: TakeOptions = {},
): Promise<TakeCreated> {
  const response = await postTake(artist, songId, uploadedMetadata(options), options.key);
  expect(response.status).toBe(201);
  return takeCreated.parse(response.body);
}
