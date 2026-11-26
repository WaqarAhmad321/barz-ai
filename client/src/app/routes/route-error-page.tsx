import { isRouteErrorResponse, useRouteError } from "react-router";
import { Button } from "@/shared/ui/button";

export function RouteErrorPage() {
  const error = useRouteError();
  const title = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : "Something broke";
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-4">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">
        The page hit an unexpected error. Reload to try again; your saved work is safe.
      </p>
      <Button
        className="self-start"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload
      </Button>
    </main>
  );
}
