import { zodResolver } from "@hookform/resolvers/zod";
import { accountDeletionRequest, type AccountDeletionRequest } from "@barz/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { toApiError } from "@/shared/api/api-error";
import { endLocalSession } from "@/shared/session/sign-out";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { Label } from "@/shared/ui/label";
import { deleteAccount } from "../api/auth-api";
import { applyFieldErrors, authErrorMessage } from "../lib/server-errors";
import { FormAlert } from "./form-alert";
import { PasswordField } from "./text-field";

const DELETED_ITEMS = [
  "Songs, lyrics and every saved version",
  "Beats you uploaded",
  "Takes and mixes",
  "AI suggestions and history",
  "Your profile and picture",
] as const;

function DeleteAccountForm({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const confirmId = useId();
  const [understood, setUnderstood] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AccountDeletionRequest>({
    resolver: zodResolver(accountDeletionRequest),
    defaultValues: { password: "" },
  });
  const mutation = useMutation({
    mutationFn: deleteAccount,
    meta: { errorsShownInline: true },
  });

  const submit = (values: AccountDeletionRequest) => {
    setFormError(null);
    mutation.mutate(values, {
      onSuccess: () => {
        endLocalSession(queryClient, userId);
        void navigate("/sign-in", { replace: true, state: { notice: "account_deleted" } });
      },
      onError: (error) => {
        const apiError = toApiError(error);
        if (!applyFieldErrors(apiError, setError, ["password"])) {
          setFormError(authErrorMessage(apiError));
        }
      },
    });
  };

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(submit)(event)} className="grid gap-5">
      <AlertDialogHeader>
        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
        <AlertDialogDescription>
          This permanently deletes everything in your account and can&apos;t be undone:
        </AlertDialogDescription>
        <ul className="list-disc pl-5 type-body text-ink-soft">
          {DELETED_ITEMS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </AlertDialogHeader>
      <FormAlert message={formError} />
      <PasswordField
        label="Your password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <div className="flex items-center gap-3">
        <Checkbox
          id={confirmId}
          checked={understood}
          onCheckedChange={(checked) => {
            setUnderstood(checked === true);
          }}
        />
        <Label htmlFor={confirmId} className="type-body text-ink">
          I understand this can&apos;t be undone
        </Label>
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
        <Button
          type="submit"
          variant="destructive-solid"
          disabled={!understood || mutation.isPending}
        >
          {mutation.isPending ? "Deleting…" : "Delete my account"}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}

export function DeleteAccountDialog({ userId }: { userId: string }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Delete account</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <DeleteAccountForm userId={userId} />
      </AlertDialogContent>
    </AlertDialog>
  );
}
