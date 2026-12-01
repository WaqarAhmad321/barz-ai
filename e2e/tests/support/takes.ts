import { expect, type APIRequestContext } from "@playwright/test";
import { clickTrack } from "./audio-files.js";
import { API, writeHeaders } from "./stack.js";

export function field(body: unknown, name: string): string {
  const value: unknown = typeof body === "object" && body !== null ? Reflect.get(body, name) : null;
  if (typeof value !== "string") {
    throw new Error(`The response has no ${name}.`);
  }
  return value;
}

export async function readyBeat(request: APIRequestContext): Promise<string> {
  const upload = await request.post(`${API}/beats`, {
    headers: writeHeaders(),
    multipart: {
      file: { name: "rec-beat.wav", mimeType: "audio/wav", buffer: clickTrack(90, 20) },
    },
  });
  expect(upload.status()).toBe(201);
  const id = field(await upload.json(), "id");
  await expect
    .poll(
      async () => {
        return field(await (await request.get(`${API}/beats/${id}`)).json(), "analysis_status");
      },
      { timeout: 90_000, intervals: [1000] },
    )
    .toBe("ready");
  return id;
}

export async function songWithBeat(request: APIRequestContext, beatId: string): Promise<string> {
  const created = await request.post(`${API}/songs`, {
    headers: writeHeaders(),
    data: { title: "Record me" },
  });
  const id = field(await created.json(), "id");
  const linked = await request.patch(`${API}/songs/${id}`, {
    headers: { ...writeHeaders(), "Content-Type": "application/merge-patch+json" },
    data: JSON.stringify({ beat_id: beatId }),
  });
  expect(linked.status()).toBe(200);
  return id;
}

export async function saveLyrics(
  request: APIRequestContext,
  songId: string,
  lines: readonly string[],
): Promise<void> {
  const song: unknown = await (await request.get(`${API}/songs/${songId}`)).json();
  const revision: unknown =
    typeof song === "object" && song !== null ? Reflect.get(song, "revision") : null;
  expect(typeof revision).toBe("number");
  const saved = await request.put(`${API}/songs/${songId}/draft`, {
    headers: writeHeaders(),
    data: {
      base_revision: revision,
      draft: {
        sections: [
          {
            id: "verse-e2e-01",
            type: "verse",
            label: "",
            bars: lines.map((text, index) => ({ id: `verse-bar-e2e-${String(index)}`, text })),
          },
        ],
      },
    },
  });
  expect(saved.status()).toBe(200);
}

// Uploads a take over the beat and waits until the real audio service has analysed it.
export async function analysedTake(
  request: APIRequestContext,
  songId: string,
  beatId: string,
  audio: Buffer,
  role: "main" | "double" | "adlib" = "main",
): Promise<string> {
  const upload = await request.post(`${API}/songs/${songId}/takes`, {
    headers: writeHeaders(),
    multipart: {
      file: { name: "verse.wav", mimeType: "audio/wav", buffer: audio },
      metadata: JSON.stringify({
        source: "uploaded",
        beat_id: beatId,
        role,
        timing_hint: "starts_with_beat",
      }),
    },
  });
  expect(upload.status()).toBe(201);
  const takeId = field(await upload.json(), "id");
  await expect
    .poll(
      async () =>
        field(await (await request.get(`${API}/takes/${takeId}`)).json(), "analysis_status"),
      { timeout: 240_000, intervals: [2000] },
    )
    .toBe("ready");
  return takeId;
}
