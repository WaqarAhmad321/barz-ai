import { Link } from "react-router";
import type { IdeasCard as IdeasCardData } from "@barz/shared";
import { relativeAgo } from "@/shared/lib/relative-time";

export function IdeasCard({ ideas }: { ideas: IdeasCardData }) {
  return (
    <section aria-labelledby="ideas-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ideas-heading" className="type-heading">
          Ideas inbox
          {ideas.count > 0 && (
            <span className="ml-2 type-data text-ink-soft">{String(ideas.count)}</span>
          )}
        </h2>
        <Link to="/ideas" className="type-label text-ink-soft underline underline-offset-4">
          Open Ideas
        </Link>
      </div>
      {ideas.recent.length === 0 ? (
        <p className="type-body text-ink-soft">
          No ideas yet. Send 'idea …' on WhatsApp or{" "}
          <Link to="/ideas" className="underline underline-offset-4">
            add one here
          </Link>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {ideas.recent.map((item) => (
            <li key={item.id} className="flex flex-col">
              <Link to="/ideas" className="type-body break-words text-ink hover:underline">
                {item.text}
              </Link>
              <span className="type-label text-ink-soft">{relativeAgo(item.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
