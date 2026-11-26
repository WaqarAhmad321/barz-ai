import { Wordmark } from "@/shared/shell/wordmark";

export function StartupNotice({ title, detail }: { title: string; detail: string }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-4">
      <Wordmark className="h-6" label="BARZ" />
      <h1 className="type-display">{title}</h1>
      <p className="type-body text-ink-soft">{detail}</p>
    </main>
  );
}
