import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { cn } from "@/shared/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/ui/avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import { removeAvatar, uploadAvatar } from "../api/profile-api";
import { profileQuery } from "../api/profile-keys";
import { avatarErrorMessage } from "../lib/profile-form";

const ACCEPTED_TYPES = "image/jpeg,image/png,image/webp";
const PERCENT = 100;

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export function AvatarPicker({ artistName }: { artistName: string }) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const profile = useQuery(profileQuery);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);

  useEffect(
    () => () => {
      if (preview !== null) {
        URL.revokeObjectURL(preview);
      }
    },
    [preview],
  );

  const refreshAccount = () => queryClient.invalidateQueries({ queryKey: queryKeyRoots.session });

  const upload = useMutation({
    mutationFn: (file: File) => uploadAvatar(file, setProgress),
    meta: { errorsShownInline: true },
    onSuccess: (saved) => {
      queryClient.setQueryData(profileQuery.queryKey, saved);
      return refreshAccount();
    },
    onSettled: () => {
      setPreview(null);
      setProgress(null);
    },
  });

  const remove = useMutation({
    mutationFn: removeAvatar,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: profileQuery.queryKey });
      await refreshAccount();
    },
  });

  const pick = (file: File | undefined) => {
    if (file === undefined) {
      return;
    }
    setProblem(null);
    setPreview(URL.createObjectURL(file));
    setProgress(0);
    upload.mutate(file, {
      onError: (error) => {
        const apiError = toApiError(error);
        setProblem(avatarErrorMessage(apiError) ?? messageForError(apiError));
      },
    });
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropping(false);
    pick(event.dataTransfer.files[0]);
  };

  const savedUrl = profile.data?.avatar_url ?? null;
  const currentUrl = preview ?? savedUrl;
  const uploading = upload.isPending;

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => {
        setDropping(false);
      }}
      onDrop={onDrop}
      className={cn(
        "flex items-center gap-4 rounded-md border border-dashed border-control p-4",
        dropping && "border-ink bg-raised",
      )}
    >
      <Avatar className="size-20">
        {currentUrl !== null && <AvatarImage src={currentUrl} alt="" />}
        <AvatarFallback className="text-[24px]">{initialOf(artistName)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="type-heading">Profile picture</p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={ACCEPTED_TYPES}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              pick(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button
            variant="secondary"
            disabled={uploading}
            onClick={() => {
              inputRef.current?.click();
            }}
          >
            {savedUrl === null ? "Choose picture" : "Change picture"}
          </Button>
          {savedUrl !== null && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" disabled={uploading || remove.isPending}>
                  Remove picture
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove your picture?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Your initial shows instead. You can add a new picture any time.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep it</AlertDialogCancel>
                  <AlertDialogAction
                    destructive
                    onClick={() => {
                      remove.mutate();
                    }}
                  >
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
        {progress !== null && (
          <div
            role="progressbar"
            aria-label="Uploading picture"
            aria-valuemin={0}
            aria-valuemax={PERCENT}
            aria-valuenow={Math.round(progress * PERCENT)}
            className="h-1 overflow-hidden rounded-full bg-raised"
          >
            <div className="h-full bg-primary" style={{ width: `${progress * PERCENT}%` }} />
          </div>
        )}
        <p
          role={problem === null ? undefined : "alert"}
          className={cn("type-label", problem !== null && "text-danger")}
        >
          {problem ?? "JPG, PNG or WebP, up to 5 MB. Drop a file here or choose one."}
        </p>
      </div>
    </div>
  );
}
