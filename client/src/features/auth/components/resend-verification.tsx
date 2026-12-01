import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { Button } from "@/shared/ui/button";
import { resendVerification } from "../api/auth-api";
import { authErrorMessage } from "../lib/server-errors";
import { useSecondsUntil } from "../lib/use-seconds-until";
import { FormAlert } from "./form-alert";

const TOO_MANY_REQUESTS = 429;
const ALREADY_VERIFIED = "email_already_verified";
const MS_PER_SECOND = 1000;

export function ResendVerification() {
  const queryClient = useQueryClient();
  const [availableAt, setAvailableAt] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const secondsLeft = useSecondsUntil(availableAt);

  const mutation = useMutation({
    mutationFn: resendVerification,
    meta: { errorsShownInline: true },
  });

  const resend = () => {
    setError(null);
    mutation.mutate(undefined, {
      onSuccess: (result) => {
        setSent(true);
        setAvailableAt(Date.parse(result.resend_available_at));
      },
      onError: (failure) => {
        const apiError = toApiError(failure);
        if (apiError.code === ALREADY_VERIFIED) {
          void queryClient.invalidateQueries({ queryKey: queryKeyRoots.session });
          return;
        }
        if (apiError.status === TOO_MANY_REQUESTS && apiError.retryAfterSeconds !== null) {
          setAvailableAt(Date.now() + apiError.retryAfterSeconds * MS_PER_SECOND);
        }
        setError(authErrorMessage(apiError));
      },
    });
  };

  const waiting = secondsLeft > 0;
  return (
    <div className="flex flex-col gap-3">
      <FormAlert message={error} />
      <Button variant="secondary" disabled={mutation.isPending || waiting} onClick={resend}>
        {waiting ? `Resend email in ${secondsLeft}s` : "Resend email"}
      </Button>
      <p role="status" className="type-label">
        {sent ? "A new link is on its way. Older links no longer work." : ""}
      </p>
    </div>
  );
}
