import { expect } from "vitest";
import { chatStreamEvent, type ChatStreamEvent, type Draft, type SongDetail } from "@barz/shared";
import { buildAuthTestApp, type AuthTestApp } from "./auth.harness.js";
import { createSong, currentDraft, saveDraft, type Artist } from "./songs.harness.js";

export async function buildAiTestApp(env: Record<string, string> = {}): Promise<AuthTestApp> {
  return buildAuthTestApp(env);
}

// A verse whose first two bars rhyme across languages, and a hook.
export const RHYMING_DRAFT: Draft = {
  sections: [
    {
      id: "verse-001",
      type: "verse",
      label: "",
      bars: [
        { id: "verse-bar-1", text: "Raaste mushkil the, par maine seekha street pe" },
        { id: "verse-bar-2", text: "Haar ke baad hi milti hai khushi jeet pe" },
        { id: "verse-bar-3", text: "Main abhi bhi grind pe hoon, no days off" },
        { id: "verse-bar-4", text: "Mohalle ki galiyon se seedha top floor" },
      ],
    },
    {
      id: "hook-0001",
      type: "hook",
      label: "",
      bars: [{ id: "hook-bar-1", text: "Jeet pe, jeet pe, sab ki nazar jeet pe" }],
    },
  ],
};

export async function songWithDraft(
  artist: Artist,
  draft: Draft = RHYMING_DRAFT,
): Promise<SongDetail> {
  const song = await createSong(artist, { title: "Jeet Pe" });
  const saved = await saveDraft(artist, song.id, song.revision, draft);
  expect(saved.status).toBe(200);
  return song;
}

export async function revisionOf(artist: Artist, songId: string): Promise<number> {
  return (await currentDraft(artist, songId)).revision;
}

// Splits an SSE body into frames and checks each against the stream contract.
export function parseEvents(text: string): ChatStreamEvent[] {
  return text
    .split("\n\n")
    .filter((frame) => frame.startsWith("event:"))
    .map((frame) => {
      const fields: Record<string, string> = Object.fromEntries(
        frame.split("\n").map((line) => {
          const at = line.indexOf(": ");
          return [line.slice(0, at), line.slice(at + 2)];
        }),
      );
      const data: unknown = JSON.parse(String(fields.data));
      return chatStreamEvent.parse({ event: fields.event, id: Number(fields.id), data });
    });
}

export async function sendChat(artist: Artist, songId: string, body: object) {
  const response = await artist.browser.postText(`/songs/${songId}/chat/messages`, body);
  return {
    status: response.status,
    headers: response.headers,
    text: String(response.body),
    response,
  };
}

export function eventNames(events: readonly ChatStreamEvent[]): string[] {
  return events.map((event) => event.event);
}

export function lastEvent(events: readonly ChatStreamEvent[]): ChatStreamEvent {
  const last = events.at(-1);
  if (last === undefined) {
    throw new Error("The stream sent no events.");
  }
  return last;
}
