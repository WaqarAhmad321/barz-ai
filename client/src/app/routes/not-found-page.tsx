import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { PageTitle } from "@/shared/a11y/page-title";
import { sessionQuery } from "@/shared/session/session-query";
import { Button } from "@/shared/ui/button";
import { PublicFrame } from "./public-frame";

export function NotFoundPage() {
  const session = useQuery(sessionQuery);
  const signedIn = session.data !== undefined && session.data !== null;
  return (
    <PublicFrame>
      <PageTitle parts={["Not found"]} />
      <div className="flex max-w-xl flex-col items-start gap-4">
        <h1 className="type-display">This page isn't in the studio.</h1>
        <p className="type-body text-ink-soft">The link may be old or mistyped.</p>
        <Button asChild className="mt-4">
          {signedIn ? <Link to="/">Go to your studio</Link> : <Link to="/sign-in">Sign in</Link>}
        </Button>
      </div>
    </PublicFrame>
  );
}
