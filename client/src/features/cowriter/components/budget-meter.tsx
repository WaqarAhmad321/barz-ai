import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/shared/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/ui/tooltip";
import { usageQuery } from "../api/cowriter-keys";
import { budgetLeftText, resetTime } from "../lib/copy";

const NEARLY_USED_PCT = 80;

export function BudgetMeter() {
  const usage = useQuery(usageQuery());
  if (usage.data === undefined) {
    return null;
  }
  const { used_pct, resets_at, paused, provider, available } = usage.data;
  const tone =
    paused || used_pct >= 100 ? "danger" : used_pct >= NEARLY_USED_PCT ? "warning" : "outline";
  return (
    <div className="flex items-center gap-1.5">
      {provider === "stub" && <Badge variant="neutral">stub</Badge>}
      {!available ? (
        <Badge variant="danger">AI is off</Badge>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant={tone} tabIndex={0}>
              {paused ? "AI paused this month" : budgetLeftText(used_pct)}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>Resets at {resetTime(resets_at)}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
