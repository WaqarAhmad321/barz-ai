import type { WhatsappLinkCode } from "@barz/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircleOff } from "lucide-react";
import { useEffect, useState } from "react";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import {
  createLinkCode,
  unlinkWhatsapp,
  whatsappKeys,
  whatsappStatusQuery,
} from "../api/whatsapp-api";
import { WhatsappCard } from "../components/whatsapp-card";
import { secondsLeft } from "../lib/link-code";

const POLL_MS = 3_000;
const TICK_MS = 1_000;
const TOO_MANY_REQUESTS = 429;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return now;
}

export function WhatsappSettingsPage() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState<WhatsappLinkCode | null>(null);
  const nowMs = useNow(code !== null);
  const waiting = code !== null && secondsLeft(code.expires_at, nowMs) > 0;
  // While a code is showing, poll so the card flips to connected once the bot links the number.
  const status = useQuery({ ...whatsappStatusQuery, refetchInterval: waiting ? POLL_MS : false });

  const requestCode = useMutation({
    mutationFn: createLinkCode,
    onSuccess: setCode,
    onError: (error) => {
      const apiError = toApiError(error);
      notifyError(
        apiError.status === TOO_MANY_REQUESTS ? "Too many codes. Try again later." : apiError,
      );
    },
  });
  const unlink = useMutation({
    mutationFn: unlinkWhatsapp,
    onSuccess: () => {
      setCode(null);
      return queryClient.invalidateQueries({ queryKey: whatsappKeys.all() });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <PageTitle parts={["WhatsApp", "Settings"]} />
      <header className="flex flex-col gap-2">
        <h1 className="type-display">WhatsApp</h1>
        <p className="type-body text-ink-soft">
          Your pocket inbox: send ideas to the BARZ bot and they land in your studio.
        </p>
      </header>

      {status.isPending && <LoadingBlock label="Loading WhatsApp status" />}
      {status.isError && (
        <ErrorState
          title="We couldn't load your WhatsApp status"
          detail={messageForError(toApiError(status.error))}
          onRetry={() => void status.refetch()}
          retrying={status.isFetching}
        />
      )}
      {status.isSuccess && !status.data.enabled && (
        <EmptyState icon={MessageCircleOff} title="WhatsApp isn't turned on for this studio" />
      )}
      {status.isSuccess && status.data.enabled && (
        <WhatsappCard
          status={status.data}
          code={code}
          nowMs={nowMs}
          requesting={requestCode.isPending}
          unlinking={unlink.isPending}
          onRequestCode={() => {
            requestCode.mutate();
          }}
          onUnlink={() => {
            unlink.mutate();
          }}
        />
      )}
    </div>
  );
}
