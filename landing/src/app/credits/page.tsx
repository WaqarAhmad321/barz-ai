import type { Metadata } from "next";
import Link from "next/link";
import { NoticeDocument } from "../../components/notice-document";
import { parseNoticeMarkdown } from "../../lib/notice-markdown";
import { Container } from "@/components/container";
import { SiteFooter } from "@/components/site-footer";
import { Wordmark } from "@/components/wordmark";
import { credits } from "@/content/home";
import { buildEngineData, engineDataNotice } from "@/lib/page-data";

export const metadata: Metadata = {
  title: credits.title,
  description: credits.description,
  alternates: { canonical: "/credits" },
};

interface CreditRowProps {
  name: string;
  by?: string;
  licence: string;
  licenceUrl?: string;
  sourceUrl: string;
}

function CreditRow({ name, by, licence, licenceUrl, sourceUrl }: CreditRowProps) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-1 border-b border-line py-5 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)] md:items-baseline md:gap-6">
      <p className="lyric text-ink">
        {name}
        {by ? <span className="text-ink-soft"> · {by}</span> : null}
      </p>
      <p className="ui text-ink-soft">
        <span className="sr-only">{credits.licenceLabel}: </span>
        {licenceUrl ? (
          <a
            href={licenceUrl}
            className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink"
          >
            {licence}
          </a>
        ) : (
          licence
        )}
      </p>
      <p className="ui">
        <a
          href={sourceUrl}
          className="inline-flex min-h-11 items-center text-ink-soft underline underline-offset-4 hover:text-ink"
        >
          {credits.sourceLabel}
        </a>
      </p>
    </li>
  );
}

export default function CreditsPage() {
  const { data } = buildEngineData();
  const notice = engineDataNotice();
  const sources = data?.sources ?? [];

  return (
    <>
      <header className="border-b border-line">
        <Container className="flex h-16 items-center justify-between md:h-[72px]">
          <Link
            href="/"
            aria-label={credits.home}
            className="-mx-2 inline-flex min-h-11 items-center rounded-lg px-2 text-ink"
          >
            <Wordmark className="h-[22px] w-auto md:h-6" />
          </Link>
          <Link
            href="/"
            className="ui inline-flex min-h-11 items-center text-ink-soft hover:text-ink"
          >
            {credits.back}
          </Link>
        </Container>
      </header>
      <main id="main" className="pt-[72px] pb-[72px] md:pt-[120px] md:pb-[140px]">
        <Container className="max-w-[1000px]">
          <h1 className="display-section text-ink">{credits.headline}</h1>
          <p className="lead mt-4 max-w-[60ch]">{credits.line}</p>

          <h2 className="ui mt-14 text-ink">{credits.fontsHeading}</h2>
          <ul className="mt-2 border-t border-line">
            {credits.fonts.map((font) => (
              <CreditRow key={font.name} {...font} />
            ))}
          </ul>

          {sources.length > 0 ? (
            <>
              <h2 className="ui mt-14 text-ink">{credits.dataHeading}</h2>
              <p className="lead mt-2">{credits.dataLine}</p>
              <ul className="mt-4 border-t border-line">
                {sources.map((source) => (
                  <CreditRow
                    key={source.id}
                    name={source.name}
                    licence={source.licence}
                    sourceUrl={source.url}
                  />
                ))}
              </ul>
            </>
          ) : null}

          {notice ? (
            <div className="mt-14">
              <h2 className="ui text-ink">{credits.noticeHeading}</h2>
              <div lang="en" className="mt-4 rounded-2xl border border-line bg-surface p-5 md:p-8">
                <NoticeDocument blocks={parseNoticeMarkdown(notice)} />
              </div>
            </div>
          ) : null}
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
