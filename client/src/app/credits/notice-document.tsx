import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import type { Block, HeadingLevel, Inline, TableRow } from "./notice-markdown";

const HEADING_TAGS = {
  1: "h2",
  2: "h3",
  3: "h4",
  4: "h5",
  5: "h6",
  6: "h6",
} as const satisfies Record<HeadingLevel, string>;

const HEADING_TYPE = {
  1: "type-title",
  2: "type-heading",
  3: "type-ui",
  4: "type-ui",
  5: "type-ui",
  6: "type-ui",
} as const satisfies Record<HeadingLevel, string>;

function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-ink underline underline-offset-4 [overflow-wrap:anywhere] hover:text-ink-soft"
    >
      {children}
      <ExternalLink
        className="ml-1 inline size-3.5 align-[-0.125em]"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function InlineContent({ nodes }: { nodes: readonly Inline[] }) {
  return nodes.map((node) => {
    switch (node.kind) {
      case "text":
        return <span key={node.id}>{node.text}</span>;
      case "code":
        return (
          <code key={node.id} className="type-data text-ink">
            {node.text}
          </code>
        );
      case "strong":
        return (
          <strong key={node.id} className="font-semibold text-ink">
            <InlineContent nodes={node.children} />
          </strong>
        );
      case "link":
        return (
          <ExternalAnchor key={node.id} href={node.href}>
            <InlineContent nodes={node.children} />
          </ExternalAnchor>
        );
    }
  });
}

function NoticeTable({ header, rows }: { header: TableRow; rows: readonly TableRow[] }) {
  return (
    <table className="w-full table-fixed border-collapse text-left type-body text-ink-soft">
      <thead>
        <tr>
          {header.cells.map((cell) => (
            <th
              key={cell.id}
              scope="col"
              className="border-b border-line py-2 pr-3 align-bottom type-label first:w-1/2"
            >
              <InlineContent nodes={cell.content} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-b border-line">
            {row.cells.map((cell) => (
              <td key={cell.id} className="py-3 pr-3 align-top [overflow-wrap:anywhere]">
                <InlineContent nodes={cell.content} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NoticeBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading": {
      const Heading = HEADING_TAGS[block.level];
      return (
        <Heading className={`${HEADING_TYPE[block.level]} text-ink`}>
          <InlineContent nodes={block.content} />
        </Heading>
      );
    }
    case "paragraph":
      return (
        <p className="type-body text-ink-soft">
          <InlineContent nodes={block.content} />
        </p>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-2 pl-5 type-body text-ink-soft">
          {block.items.map((item) => (
            <li key={item.id}>
              <InlineContent nodes={item.content} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return <NoticeTable header={block.header} rows={block.rows} />;
    case "code":
      return (
        <pre className="rounded-sm border border-line bg-surface p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink-soft [overflow-wrap:anywhere]">
          {block.text}
        </pre>
      );
  }
}

export function NoticeDocument({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div className="flex flex-col gap-4">
      {blocks.map((block) => (
        <NoticeBlock key={block.id} block={block} />
      ))}
    </div>
  );
}
