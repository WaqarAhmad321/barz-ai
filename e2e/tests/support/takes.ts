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
