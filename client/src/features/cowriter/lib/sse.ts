import { chatStreamEvent, type ChatStreamEvent } from "@barz/shared";

const FRAME_END = /\r?\n\r?\n/u;

function parseFrame(frame: string): ChatStreamEvent | null {
  const fields = new Map<string, string>();
  for (const line of frame.split(/\r?\n/u)) {
    if (line === "" || line.startsWith(":")) {
      continue;
    }
    const at = line.indexOf(":");
    const name = at < 0 ? line : line.slice(0, at);
    const value = at < 0 ? "" : line.slice(at + 1).replace(/^ /u, "");
    fields.set(
      name,
      name === "data" && fields.has("data") ? `${fields.get("data") ?? ""}\n${value}` : value,
    );
  }
  const event = fields.get("event");
  const data = fields.get("data");
  if (event === undefined || data === undefined) {
    return null;
  }
  const payload: unknown = JSON.parse(data);
  return chatStreamEvent.parse({ event, id: Number(fields.get("id") ?? 0), data: payload });
}

// Server-sent events arrive in arbitrary chunks; a frame is complete at a blank line. Comments
// (": ping") carry no event. A frame that breaks the stream contract throws.
export function createSseParser() {
  let buffer = "";
  return {
    push(chunk: string): ChatStreamEvent[] {
      buffer += chunk;
      const frames = buffer.split(FRAME_END);
      buffer = frames.pop() ?? "";
      return frames.flatMap((frame) => parseFrame(frame) ?? []);
    },
  };
}
