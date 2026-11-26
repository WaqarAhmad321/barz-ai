import { useRouteError } from "react-router";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { isChunkLoadError } from "@/shared/lib/chunk-reload";
import { ErrorState } from "@/shared/ui/error-state";
import { RootErrorBody } from "./root-error-page";

export function PageError({ area = "page" }: { area?: "page" | "tab" }) {
  const error = useRouteError();
  if (isChunkLoadError(error)) {
    return (
      <div className="flex max-w-xl flex-col items-start gap-3 p-6">
        <RootErrorBody error={error} />
      </div>
    );
  }
  const detail = error instanceof ApiError ? messageForError(error) : "Your saved lyrics are safe.";
  return (
    <ErrorState
      title={area === "tab" ? "This tab hit a problem." : "This page hit a problem."}
      detail={detail}
      retryLabel="Reload"
      onRetry={() => {
        window.location.reload();
      }}
    />
  );
}
