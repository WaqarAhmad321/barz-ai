import type { ReactNode } from "react";
import { Link } from "react-router";
import { MAIN_CONTENT_ID } from "@/shared/a11y/page-title-utils";
import { Wordmark } from "@/shared/shell/wordmark";

export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-1 flex-col">
      <header className="mx-auto flex h-topbar w-full max-w-page items-center px-4 sm:px-8">
        <Link to="/" aria-label="BARZ AI" className="flex min-h-11 items-center">
          <Wordmark className="h-5" label="BARZ" />
        </Link>
      </header>
      <main
        id={MAIN_CONTENT_ID}
        className="mx-auto w-full max-w-page flex-1 px-4 pt-10 pb-16 sm:px-8 sm:pt-16"
      >
        {children}
      </main>
    </div>
  );
}
