import { z } from "zod";

const FIELD_LINE = /^- ([A-Za-z ]+):\s*(.+)$/;
const FENCE = "```";
const SOURCE_HEADING = "## ";
const TITLE_HEADING = "# ";

export const noticeSource = z.object({
  title: z.string().min(1),
  licence: z.string().min(1),
  licence_url: z.url({ protocol: /^https$/ }),
  source_url: z.url({ protocol: /^https$/ }).nullable(),
  used_for: z.string().nullable(),
  attribution: z.array(z.string()),
  notice: z.string().nullable(),
});
export type NoticeSource = z.infer<typeof noticeSource>;

export interface DataNotice {
  readonly intro: readonly string[];
  readonly sources: readonly NoticeSource[];
}

interface Draft {
  title: string;
  fields: Map<string, string>;
  paragraphs: string[];
  notice: string[] | null;
}

function paragraphsOf(lines: readonly string[]): string[] {
  return lines
    .join("\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .filter((paragraph) => paragraph !== "");
}

function toSource(draft: Draft): NoticeSource {
  return noticeSource.parse({
    title: draft.title,
    licence: draft.fields.get("licence"),
    licence_url: draft.fields.get("licence link"),
    source_url: draft.fields.get("source") ?? null,
    used_for: draft.fields.get("used for") ?? null,
    attribution: paragraphsOf(draft.paragraphs),
    notice: draft.notice === null ? null : draft.notice.join("\n").trimEnd(),
  });
}

export function parseNotice(markdown: string): DataNotice {
  const intro: string[] = [];
  const drafts: Draft[] = [];
  let inFence = false;

  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    const current = drafts.at(-1);
    if (line.startsWith(FENCE)) {
      inFence = !inFence;
      if (inFence && current !== undefined) {
        current.notice = [];
      }
      continue;
    }
    if (inFence) {
      current?.notice?.push(line);
      continue;
    }
    if (line.startsWith(SOURCE_HEADING)) {
      drafts.push({
        title: line.slice(SOURCE_HEADING.length).trim(),
        fields: new Map(),
        paragraphs: [],
        notice: null,
      });
      continue;
    }
    if (line.startsWith(TITLE_HEADING)) {
      continue;
    }
    const field = FIELD_LINE.exec(line);
    if (current !== undefined && field !== null) {
      const [, name = "", value = ""] = field;
      current.fields.set(name.trim().toLowerCase(), value.trim());
      continue;
    }
    (current?.paragraphs ?? intro).push(line);
  }

  return { intro: paragraphsOf(intro), sources: drafts.map(toSource) };
}
