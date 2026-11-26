import { Wordmark } from "@/shared/shell/wordmark";

export function AppLoading() {
  return (
    <div
      role="status"
      className="flex min-h-svh flex-col items-center justify-center gap-4 bg-page"
    >
      <Wordmark className="h-7 text-ink-faint" label="BARZ" />
      <span className="sr-only">Opening your studio</span>
    </div>
  );
}
