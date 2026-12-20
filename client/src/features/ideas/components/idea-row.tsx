import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import type { Idea } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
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
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { deleteIdea, ideaKeys, startSongFromIdea } from "../api/ideas-api";
import { linkLabel } from "../lib/links";
import { relativeAgo } from "@/shared/lib/relative-time";

const IDEA_ALREADY_USED = "idea_already_used";

export function IdeaRow({ idea }: { idea: Idea }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ideaKeys.all() }),
      queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      queryClient.invalidateQueries({ queryKey: queryKeyRoots.songs }),
    ]);

  const start = useMutation({
    mutationFn: () => startSongFromIdea(idea.id),
    onSuccess: async ({ song_id }) => {
      await refresh();
      await navigate(`/songs/${song_id}/write`);
    },
    onError: async (error) => {
      const apiError = toApiError(error);
      if (apiError.code === IDEA_ALREADY_USED) {
        await refresh();
      }
      notifyError(apiError);
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteIdea(idea.id),
    onSuccess: async () => {
      await refresh();
      notifySuccess("Idea deleted.");
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  return (
    <li className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4">
      <p className="type-body break-words whitespace-pre-wrap text-ink">{idea.text}</p>
      {idea.links.length > 0 && (
        <ul className="flex flex-col gap-1">
          {idea.links.map((link) => (
            <li key={link} className="min-w-0">
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="type-label break-all text-ink-soft underline underline-offset-4 hover:text-ink"
              >
                {linkLabel(link)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {idea.source === "whatsapp" && (
          <Badge variant="outline">
            <MessageCircle aria-hidden /> WhatsApp
          </Badge>
        )}
        <time dateTime={idea.created_at} className="type-label text-ink-soft">
          {relativeAgo(idea.created_at)}
        </time>
        <div className="ml-auto flex gap-2">
          {idea.song_id === null ? (
            <Button
              variant="secondary"
              size="dense"
              disabled={start.isPending}
              onClick={() => {
                start.mutate();
              }}
            >
              Start a song
            </Button>
          ) : (
            <Button variant="secondary" size="dense" asChild>
              <Link to={`/songs/${idea.song_id}/write`}>Open song</Link>
            </Button>
          )}
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              setConfirmDelete(true);
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this idea?</AlertDialogTitle>
            <AlertDialogDescription>
              {idea.song_id === null
                ? "The note is removed from your inbox."
                : "The note is removed from your inbox. The song you made from it stays."}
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
              Delete idea
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
