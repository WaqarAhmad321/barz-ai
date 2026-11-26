export type Inline =
  | { readonly kind: "text"; readonly id: string; readonly text: string }
  | { readonly kind: "code"; readonly id: string; readonly text: string }
  | { readonly kind: "strong"; readonly id: string; readonly children: readonly Inline[] }
  | {
      readonly kind: "link";
      readonly id: string;
      readonly href: string;
      readonly children: readonly Inline[];
    };

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface TableCell {
  readonly id: string;
  readonly content: readonly Inline[];
}

export interface TableRow {
  readonly id: string;
  readonly cells: readonly TableCell[];
}

export type Block =
  | {
      readonly kind: "heading";
      readonly id: string;
      readonly level: HeadingLevel;
      readonly content: readonly Inline[];
    }
  | { readonly kind: "paragraph"; readonly id: string; readonly content: readonly Inline[] }
  | { readonly kind: "list"; readonly id: string; readonly items: readonly TableCell[] }
  | {
      readonly kind: "table";
      readonly id: string;
      readonly header: TableRow;
      readonly rows: readonly TableRow[];
    }
  | { readonly kind: "code"; readonly id: string; readonly text: string };

const FENCE = "```";
const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^[-*]\s+(.*)$/;
const CONTINUATION = /^\s{2,}\S/;
const TABLE_SEPARATOR = /^\|?(\s*:?-{3,}:?\s*\|)+(\s*:?-{3,}:?\s*)?$/;
const CELL_DIVIDER = /(?<!\\)\|/;
const INLINE_TOKEN =
  /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(https:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;

const HEADING_LEVELS = [1, 2, 3, 4, 5, 6] as const;

function headingLevel(hashes: string): HeadingLevel {
  return HEADING_LEVELS[hashes.length - 1] ?? 6;
}

function safeHref(raw: string): string | null {
  if (!URL.canParse(raw)) {
    return null;
  }
  return new URL(raw).protocol === "https:" ? raw : null;
}

export function parseInline(source: string, idPrefix: string): Inline[] {
  const nodes: Inline[] = [];
  let cursor = 0;
  for (const match of source.matchAll(INLINE_TOKEN)) {
    const at = match.index;
    if (at > cursor) {
      nodes.push({ kind: "text", id: `${idPrefix}:${cursor}`, text: source.slice(cursor, at) });
    }
    const id = `${idPrefix}:${at}`;
    const [whole, code, strong, linkText, linkHref, bareUrl] = match;
    if (code !== undefined) {
      nodes.push({ kind: "code", id, text: code });
    } else if (strong !== undefined) {
      nodes.push({ kind: "strong", id, children: parseInline(strong, id) });
    } else if (linkText !== undefined && linkHref !== undefined) {
      const href = safeHref(linkHref);
      nodes.push(
        href === null
          ? { kind: "text", id, text: whole }
          : { kind: "link", id, href, children: parseInline(linkText, id) },
      );
    } else if (bareUrl !== undefined) {
      nodes.push({
        kind: "link",
        id,
        href: bareUrl,
        children: [{ kind: "text", id, text: bareUrl }],
      });
    }
    cursor = at + whole.length;
  }
  if (cursor < source.length) {
    nodes.push({ kind: "text", id: `${idPrefix}:${cursor}`, text: source.slice(cursor) });
  }
  return nodes;
}

function splitCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(CELL_DIVIDER).map((cell) => cell.trim().replaceAll("\\|", "|"));
}

function tableRow(line: string, lineNumber: number): TableRow {
  const id = `line-${lineNumber}`;
  return {
    id,
    cells: splitCells(line).map((cell, column) => ({
      id: `${id}:${column}`,
      content: parseInline(cell, `${id}:${column}`),
    })),
  };
}

function isTableStart(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  const next = lines[index + 1] ?? "";
  return line.trimStart().startsWith("|") && TABLE_SEPARATOR.test(next.trim());
}

function startsBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  return (
    line.trim() === "" ||
    line.startsWith(FENCE) ||
    HEADING.test(line) ||
    LIST_ITEM.test(line) ||
    isTableStart(lines, index)
  );
}

export function parseNoticeMarkdown(markdown: string): Block[] {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const id = `line-${index + 1}`;

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    if (line.startsWith(FENCE)) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").startsWith(FENCE)) {
        body.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push({ kind: "code", id, text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      const [, hashes = "#", text = ""] = heading;
      blocks.push({
        kind: "heading",
        id,
        level: headingLevel(hashes),
        content: parseInline(text.trim(), id),
      });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const header = tableRow(line, index + 1);
      index += 2;
      const rows: TableRow[] = [];
      while (index < lines.length && (lines[index] ?? "").trimStart().startsWith("|")) {
        rows.push(tableRow(lines[index] ?? "", index + 1));
        index += 1;
      }
      blocks.push({ kind: "table", id, header, rows });
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const items: { id: string; text: string }[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        const item = LIST_ITEM.exec(current);
        const last = items.at(-1);
        if (item !== null) {
          items.push({ id: `line-${index + 1}`, text: item[1] ?? "" });
        } else if (last !== undefined && CONTINUATION.test(current)) {
          last.text = `${last.text} ${current.trim()}`;
        } else {
          break;
        }
        index += 1;
      }
      blocks.push({
        kind: "list",
        id,
        items: items.map((item) => ({ id: item.id, content: parseInline(item.text, item.id) })),
      });
      continue;
    }

    const paragraph: string[] = [line.trim()];
    index += 1;
    while (index < lines.length && !startsBlock(lines, index)) {
      paragraph.push((lines[index] ?? "").trim());
      index += 1;
    }
    blocks.push({ kind: "paragraph", id, content: parseInline(paragraph.join(" "), id) });
  }

  return blocks;
}
