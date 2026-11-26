import { createContext, use, useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import { useAnnounce } from "./announcer-context";
import { focusMainHeading, formatPageTitle } from "./page-title-utils";

type ReportPage = (title: string, pathname: string) => void;

const PageTitleContext = createContext<ReportPage | null>(null);

export function PageTitleProvider({ children }: { children: ReactNode }) {
  const announce = useAnnounce();
  const lastPathname = useRef<string | null>(null);

  const report: ReportPage = (title, pathname) => {
    document.title = title;
    const isFirstPage = lastPathname.current === null;
    const isNewPage = lastPathname.current !== pathname;
    lastPathname.current = pathname;
    if (isFirstPage || !isNewPage) {
      return;
    }
    focusMainHeading(document);
    announce(title);
  };

  return <PageTitleContext value={report}>{children}</PageTitleContext>;
}

export function PageTitle({ parts }: { parts: readonly string[] }) {
  const report = use(PageTitleContext);
  const { pathname } = useLocation();
  const title = formatPageTitle(parts);

  useEffect(() => {
    if (report === null) {
      document.title = title;
      return;
    }
    report(title, pathname);
  }, [report, title, pathname]);

  return null;
}
