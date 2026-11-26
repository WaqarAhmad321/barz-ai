import type { ReactNode } from "react";
import { Link } from "react-router";
import { Wordmark } from "@/shared/shell/wordmark";

const DEFAULT_COUPLET = [
  "Gira tha jab, koi na bana mera yaar",
  "Aaj wohi log kehte, bhai tu toh hai star",
] as const;

export interface PanelBars {
  readonly lines: readonly string[];
}

function lastWord(line: string): { head: string; tail: string } {
  const match = /^(.*?)(\S+)(\s*)$/u.exec(line);
  return match === null ? { head: line, tail: "" } : { head: match[1] ?? "", tail: match[2] ?? "" };
}

function PanelLines({ lines }: { lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-3">
      {lines.map((line, index) => {
        const { head, tail } = lastWord(line);
        return (
          <p key={`${index}-${line}`} dir="auto" className="type-lyric break-words">
            {head}
            <span className="underline decoration-rhyme-1 decoration-2 underline-offset-4">
              {tail}
            </span>
          </p>
        );
      })}
    </div>
  );
}

export function AuthFrame({ bars, children }: { bars?: PanelBars | null; children: ReactNode }) {
  const handoff = bars !== undefined && bars !== null && bars.lines.length > 0;
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <aside
        data-theme="dark"
        className="flex min-h-30 flex-col justify-between gap-8 bg-page px-6 py-6 text-ink md:min-h-svh md:w-2/5 md:px-12 md:py-10"
      >
        <Link to="/" aria-label="BARZ AI home" className="flex min-h-11 w-fit items-center">
          <Wordmark className="h-5" label="BARZ" />
        </Link>
        <div className="hidden flex-col gap-4 md:flex">
          {handoff && <p className="type-label">Your bars are waiting</p>}
          <PanelLines lines={handoff ? bars.lines : DEFAULT_COUPLET} />
        </div>
      </aside>
      <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8 md:py-16">
        <div className="flex w-full max-w-[400px] flex-col gap-6">{children}</div>
      </div>
    </div>
  );
}
