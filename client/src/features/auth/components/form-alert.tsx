import { CircleAlert } from "lucide-react";

export function FormAlert({ message }: { message: string | null }) {
  if (message === null) {
    return null;
  }
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-sm border border-danger px-3 py-2 type-ui text-danger"
    >
      <CircleAlert aria-hidden strokeWidth={1.75} className="mt-0.5 size-4 shrink-0" />
      {message}
    </p>
  );
}

export function FormNotice({ message }: { message: string }) {
  return (
    <p role="status" className="rounded-sm border border-line bg-raised px-3 py-2 type-ui">
      {message}
    </p>
  );
}
