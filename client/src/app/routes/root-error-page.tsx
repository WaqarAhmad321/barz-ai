import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useRevalidator, useRouteError } from "react-router";
import { ApiError } from "@/shared/api/api-error";
import { isRetryableError, messageForError } from "@/shared/api/error-message";
import { PageTitle } from "@/shared/a11y/page-title";
import {
  hasChunkReloadMarker,
  isChunkLoadError,
  reloadOnceForChunkError,
} from "@/shared/lib/chunk-reload";
import { Button } from "@/shared/ui/button";
import { PublicFrame } from "./public-frame";

const ICON_CLASS = "size-6";

function reloadPage(): void {
  window.location.reload();
}

function ServerDown({ error }: { error: ApiError }) {
  const revalidator = useRevalidator();
  const queryClient = useQueryClient();
  const retrying = revalidator.state === "loading";
  return (
    <>
      <PageTitle parts={["Can't reach the studio"]} />
      <CloudOff className={`${ICON_CLASS} text-warning`} strokeWidth={1.75} aria-hidden />
      <h1 className="type-display">Can't reach the studio right now.</h1>
      <p className="type-body text-ink-soft" aria-live="polite">
        {messageForError(error)} Your saved lyrics are safe.
      </p>
      <Button
        className="mt-4"
        disabled={retrying}
        onClick={() => {
          void queryClient.resetQueries().then(() => revalidator.revalidate());
        }}
      >
        {retrying ? "Retrying…" : "Retry"}
      </Button>
    </>
  );
}

function Updated() {
  return (
    <>
      <PageTitle parts={["Update ready"]} />
      <RefreshCw className={`${ICON_CLASS} text-ink-soft`} strokeWidth={1.75} aria-hidden />
      <h1 className="type-display">BARZ AI was updated.</h1>
      <p className="type-body text-ink-soft">Reload to get the new version.</p>
      <Button className="mt-4" onClick={reloadPage}>
        Reload
      </Button>
    </>
  );
}

function SomethingBroke() {
  return (
    <>
      <PageTitle parts={["Something broke"]} />
      <TriangleAlert className={`${ICON_CLASS} text-danger`} strokeWidth={1.75} aria-hidden />
      <h1 className="type-display">Something broke.</h1>
      <p className="type-body text-ink-soft">Your saved lyrics are safe.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={reloadPage}>Reload</Button>
        <Button variant="secondary" asChild>
          <a href="/">Go to your studio</a>
        </Button>
      </div>
    </>
  );
}

function ChunkError() {
  const [willReload] = useState(() => !hasChunkReloadMarker());
  useEffect(() => {
    if (willReload) {
      reloadOnceForChunkError(reloadPage);
    }
  }, [willReload]);
  return willReload ? null : <Updated />;
}

export function RootErrorBody({ error }: { error: unknown }) {
  if (isChunkLoadError(error)) {
    return <ChunkError />;
  }
  if (error instanceof ApiError && isRetryableError(error)) {
    return <ServerDown error={error} />;
  }
  return <SomethingBroke />;
}

export function RootErrorPage() {
  const error = useRouteError();
  return (
    <PublicFrame>
      <div className="flex max-w-xl flex-col items-start gap-3">
        <RootErrorBody error={error} />
      </div>
    </PublicFrame>
  );
}
