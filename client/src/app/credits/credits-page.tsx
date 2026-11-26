import { ExternalLink } from "lucide-react";
import noticeMarkdown from "virtual:barz-data-notice";
import { PageTitle } from "@/shared/a11y/page-title";
import { PublicFrame } from "../routes/public-frame";
import { parseNotice, type NoticeSource } from "./parse-notice";

const notice = parseNotice(noticeMarkdown);

function noticeParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .filter((paragraph) => paragraph !== "");
}

function ExternalAnchor({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-6 items-center gap-1 text-ink underline underline-offset-4 hover:text-ink-soft"
    >
      {children}
      <ExternalLink className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

function SourceEntry({ source }: { source: NoticeSource }) {
  return (
    <article className="flex flex-col gap-3 border-t border-line py-6">
      <h2 className="type-title">{source.title}</h2>
      {source.used_for !== null && <p className="type-body text-ink-soft">{source.used_for}</p>}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5">
        <dt className="type-label">Licence</dt>
        <dd className="type-ui">
          <ExternalAnchor href={source.licence_url}>{source.licence}</ExternalAnchor>
        </dd>
        {source.source_url !== null && (
          <>
            <dt className="type-label">Source</dt>
            <dd className="type-ui break-words">
              <ExternalAnchor href={source.source_url}>
                {new URL(source.source_url).host}
              </ExternalAnchor>
            </dd>
          </>
        )}
      </dl>
      {source.attribution.map((paragraph) => (
        <p key={paragraph} className="type-body text-ink-soft">
          {paragraph}
        </p>
      ))}
      {source.notice !== null && (
        <div
          aria-label={`${source.title} licence notice`}
          role="group"
          className="flex flex-col gap-3 rounded-sm border border-line bg-surface p-4 text-[13px] leading-relaxed text-ink-soft"
        >
          {noticeParagraphs(source.notice).map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      )}
    </article>
  );
}

export function CreditsPage() {
  return (
    <PublicFrame>
      <PageTitle parts={["Credits"]} />
      <div className="flex max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-3">
          <h1 className="type-display">Credits</h1>
          {notice.intro.map((paragraph) => (
            <p key={paragraph} className="type-body text-ink-soft">
              {paragraph}
            </p>
          ))}
        </header>
        <div className="flex flex-col">
          {notice.sources.map((source) => (
            <SourceEntry key={source.title} source={source} />
          ))}
        </div>
      </div>
    </PublicFrame>
  );
}
