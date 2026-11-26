import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NoticeDocument } from "./notice-document";
import { parseNoticeMarkdown } from "./notice-markdown";

const NOTICE = [
  "# Lyric engine data",
  "",
  "Built from <img src=x onerror=alert(1)> the sources below.",
  "",
  "| Source | Licence | Link |",
  "|---|---|---|",
  "| CMU Pronouncing Dictionary | BSD-2-Clause | https://github.com/cmusphinx/cmudict |",
  "",
  "## CMU Pronouncing Dictionary notice",
  "",
  "```",
  "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.",
  "   The contents of this file are deemed to be source code.",
  "```",
].join("\n");

describe("NoticeDocument", () => {
  it("renders headings under the page title, a real table and the notice verbatim", () => {
    const { container } = render(<NoticeDocument blocks={parseNoticeMarkdown(NOTICE)} />);
    expect(screen.getByRole("heading", { level: 2, name: "Lyric engine data" })).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 3, name: "CMU Pronouncing Dictionary notice" }),
    ).toBeVisible();
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Source",
      "Licence",
      "Link",
    ]);
    const row = screen.getByRole("row", { name: /CMU Pronouncing Dictionary/ });
    expect(row).toHaveTextContent("BSD-2-Clause");
    const link = screen.getByRole("link", { name: /github\.com\/cmusphinx\/cmudict/ });
    expect(link).toHaveAttribute("href", "https://github.com/cmusphinx/cmudict");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(container.querySelector("pre")?.textContent).toBe(
      "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.\n   The contents of this file are deemed to be source code.",
    );
  });

  it("shows raw HTML in the notice as text, never as markup", () => {
    const { container } = render(<NoticeDocument blocks={parseNoticeMarkdown(NOTICE)} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeVisible();
  });
});
