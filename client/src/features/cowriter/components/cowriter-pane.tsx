import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { toApiError } from "@/shared/api/api-error";
import { cn } from "@/shared/lib/utils";
import type { CowriterPaneProps } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { notifyError } from "@/shared/ui/notify";
import { clearChat } from "../api/cowriter-api";
import { cowriterKeys } from "../api/cowriter-keys";
import { BudgetMeter } from "./budget-meter";
import { ChatView } from "./chat-view";
import { SuggestionHistory } from "./suggestion-history";
import { SuggestionTray } from "./suggestion-tray";

type Tab = "chat" | "suggestions";

// The co-writer panel in the studio: chat with bar tools, the suggestion list and the compare view.
export function CowriterPane({ tool_request, suggestion_request }: CowriterPaneProps) {
  const studio = useStudio();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("chat");
  const [openId, setOpenId] = useState<string | null>(suggestion_request?.id ?? null);
  // A margin note asked for a suggestion: open its compare view once per request.
  const [handledRequest, setHandledRequest] = useState(suggestion_request?.request_key ?? null);
  if (suggestion_request !== null && suggestion_request.request_key !== handledRequest) {
    setHandledRequest(suggestion_request.request_key);
    setOpenId(suggestion_request.id);
  }
  const [confirmClear, setConfirmClear] = useState(false);
  const clear = useMutation({
    mutationFn: () => clearChat(studio.song_id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: cowriterKeys.messages(studio.song_id) }),
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Below xl the pane is a sheet whose close button sits over the header's right end. */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 pr-14 pl-4 xl:pr-4">
        <div role="tablist" aria-label="Co-writer" className="flex gap-1">
          {(["chat", "suggestions"] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              onClick={() => {
                setTab(name);
              }}
              className={cn(
                "min-h-9 rounded-sm px-3 whitespace-nowrap type-ui",
                tab === name ? "bg-raised text-ink" : "text-ink-soft hover:text-ink",
              )}
            >
              {name === "chat" ? "Co-writer" : "Suggestions"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <BudgetMeter />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-dense" aria-label="Co-writer menu">
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  setConfirmClear(true);
                }}
              >
                Clear conversation
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {tab === "chat" ? (
          <ChatView toolRequest={tool_request} onOpenSuggestion={setOpenId} />
        ) : (
          <SuggestionHistory onOpen={setOpenId} />
        )}
      </div>
      <SuggestionTray
        suggestionId={openId}
        onOpen={setOpenId}
        onClose={() => {
          setOpenId(null);
        }}
      />
      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              The messages go. Suggestions stay in the Suggestions tab and the song history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                clear.mutate();
              }}
            >
              Clear conversation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
