import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";

export type ApiStatusState =
  { kind: "checking" } | { kind: "up" } | { kind: "down"; detail: string; retrying: boolean };

export function ApiStatusView({ state, onRetry }: { state: ApiStatusState; onRetry: () => void }) {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>API status</CardTitle>
        <CardDescription>Whether the studio can reach the BARZ AI API.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3" aria-live="polite">
        {state.kind === "checking" && <Badge variant="neutral">Checking the API…</Badge>}
        {state.kind === "up" && <Badge variant="success">API is healthy</Badge>}
        {state.kind === "down" && (
          <>
            <Badge variant="danger">API is unreachable</Badge>
            <p className="text-sm text-muted-foreground">{state.detail}</p>
            <Button variant="secondary" size="dense" disabled={state.retrying} onClick={onRetry}>
              {state.retrying ? "Retrying…" : "Retry"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
