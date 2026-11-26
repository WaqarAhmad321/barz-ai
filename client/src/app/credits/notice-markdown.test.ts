import { describe, expect, it } from "vitest";
import { parseInline, parseNoticeMarkdown, type Inline } from "./notice-markdown";

const NOTICE = [
  "# Lyric engine data: sources and licences",
  "",
  "The packs (`shared/data/*.tsv`) are built from the sources below,",
  "each pinned by URL.",
  "",
  "## Licence of the packs",
  "",
  "- `ru-lexicon.tsv` is licensed **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/).",
  "- The bundle is distributed under CC BY-SA 4.0,",
  "  with the CMU notice below.",
  "",
  "| Source | Licence | Link |",
  "|---|---|---|",
  "| CMU Pronouncing Dictionary | BSD-2-Clause | https://github.com/cmusphinx/cmudict |",
  "| Letter-to-sound rules | public domain | Implemented in `shared/src/engine/en-g2p.ts` |",
  "",
  "```",
  "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.",
  "",
  "1. Redistributions of source code must retain the above copyright",
  "   notice, this list of conditions and the following disclaimer.",
  "```",
].join("\n");

function plain(nodes: readonly Inline[]): string {
  return nodes
    .map((node) =>
      node.kind === "text" || node.kind === "code" ? node.text : plain(node.children),
    )
    .join("");
}

describe("parseNoticeMarkdown", () => {
  const blocks = parseNoticeMarkdown(NOTICE);

  it("reads headings, paragraphs, lists, a table and the fenced notice in order", () => {
    expect(blocks.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "list",
      "table",
      "code",
    ]);
  });

  it("joins wrapped paragraph and list lines", () => {
    const [, paragraph, , list] = blocks;
    expect(paragraph?.kind === "paragraph" && plain(paragraph.content)).toBe(
      "The packs (shared/data/*.tsv) are built from the sources below, each pinned by URL.",
    );
    expect(list?.kind === "list" && list.items.map((item) => plain(item.content))).toEqual([
      "ru-lexicon.tsv is licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).",
      "The bundle is distributed under CC BY-SA 4.0, with the CMU notice below.",
    ]);
  });

  it("keeps one table row per source with its cells", () => {
    const table = blocks.find((block) => block.kind === "table");
    expect(
      table?.kind === "table" && table.header.cells.map((cell) => plain(cell.content)),
    ).toEqual(["Source", "Licence", "Link"]);
    expect(
      table?.kind === "table" &&
        table.rows.map((row) => row.cells.map((cell) => plain(cell.content))),
    ).toEqual([
      ["CMU Pronouncing Dictionary", "BSD-2-Clause", "https://github.com/cmusphinx/cmudict"],
      ["Letter-to-sound rules", "public domain", "Implemented in shared/src/engine/en-g2p.ts"],
    ]);
  });

  it("keeps the fenced notice verbatim", () => {
    const code = blocks.at(-1);
    expect(code?.kind === "code" && code.text).toBe(
      [
        "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.",
        "",
        "1. Redistributions of source code must retain the above copyright",
        "   notice, this list of conditions and the following disclaimer.",
      ].join("\n"),
    );
  });
});

describe("parseInline", () => {
  it("links a bare https URL without its closing bracket or full stop", () => {
    const nodes = parseInline("licensed (https://creativecommons.org/licenses/by-sa/4.0/).", "p");
    const link = nodes.find((node) => node.kind === "link");
    expect(link?.kind === "link" && link.href).toBe(
      "https://creativecommons.org/licenses/by-sa/4.0/",
    );
    expect(plain(nodes)).toBe("licensed (https://creativecommons.org/licenses/by-sa/4.0/).");
  });

  it("links only https targets and leaves markup as text", () => {
    const nodes = parseInline(
      "[safe](https://example.org) [bad](javascript:alert(1)) <script>x</script>",
      "p",
    );
    expect(
      nodes.filter((node) => node.kind === "link").map((node) => node.kind === "link" && node.href),
    ).toEqual(["https://example.org"]);
    expect(plain(nodes)).toContain("<script>x</script>");
  });
});
