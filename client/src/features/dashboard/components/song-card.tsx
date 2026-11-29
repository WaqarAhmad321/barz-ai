import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { SONG_STATUSES, type SongStatus, type SongSummary } from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { cn } from "@/shared/lib/utils";
import { STATUS_LABELS } from "@/shared/lib/song-status";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { notifySuccess } from "@/shared/ui/notify";
import { copySong, deleteSong, updateSong } from "../api/dashboard-api";
import { editedAgo, studioPathFor } from "../lib/song-links";

function ProgressRing({ value }: { value: number }) {
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      viewBox="0 0 36 36"
      className="size-9 -rotate-90"
      role="img"
      aria-label={`${String(value)}% done`}
    >
      <circle cx="18" cy="18" r={radius} className="fill-none stroke-line" strokeWidth="4" />
      <circle
        cx="18"
        cy="18"
        r={radius}
        className="fill-none stroke-ink"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value / 100)}
      />
    </svg>
  );
}

function useCardActions(song: SongSummary) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      queryClient.invalidateQueries({ queryKey: queryKeyRoots.songs }),
    ]);
  return {
    update: useMutation({
      mutationFn: (patch: { status?: SongStatus; archived?: boolean }) =>
        updateSong(song.id, patch),
      onSettled: refresh,
    }),
    copy: useMutation({ mutationFn: () => copySong(song.id), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => deleteSong(song.id), onSuccess: refresh }),
  };
}

export function SongCard({ song, large = false }: { song: SongSummary; large?: boolean }) {
  const navigate = useNavigate();
  const actions = useCardActions(song);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = actions.update.variables?.status ?? song.status;
  const archived =
    actions.update.isPending && actions.update.variables.archived !== undefined
      ? actions.update.variables.archived
      : song.archived_at !== null;

  return (
    <article
      className={cn(
        "relative flex flex-col gap-3 rounded-md border border-line bg-surface p-4 transition-colors hover:border-control focus-within:border-control",
        large && "md:p-5",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className={cn("truncate text-ink", large ? "type-heading" : "type-ui font-semibold")}>
            <Link
              to={studioPathFor(song)}
              className="after:absolute after:inset-0 focus-visible:outline-none"
            >
              {song.title}
            </Link>
          </h3>
          <p className="truncate type-body text-ink-soft">{song.theme ?? "No theme yet"}</p>
        </div>
        <ProgressRing value={song.progress} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{STATUS_LABELS[status].label}</Badge>
        {archived && <Badge variant="outline">Archived</Badge>}
        {song.moods.slice(0, 3).map((mood) => (
          <span key={mood} className="type-label capitalize text-ink-soft">
            {mood}
          </span>
        ))}
      </div>
      <p className="type-data text-ink-soft">
        {song.stats.bar_count} bars
        {song.beat === null
          ? ""
          : ` · ${song.beat.title}${song.beat.bpm === null ? "" : ` ${String(Math.round(song.beat.bpm))} BPM`}`}{" "}
        · {editedAgo(song.activity_at)}
      </p>
      <div className="absolute right-2 bottom-2 z-10">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-dense" aria-label={`Menu for ${song.title}`}>
              <Ellipsis aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Status</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {SONG_STATUSES.map((option) => (
                  <DropdownMenuItem
                    key={option}
                    onSelect={() => {
                      actions.update.mutate({ status: option });
                    }}
                  >
                    {STATUS_LABELS[option].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              onSelect={() => {
                actions.copy.mutate(undefined, {
                  onSuccess: (created) => {
                    notifySuccess("Copied.");
                    void navigate(`/songs/${created.id}/write`);
                  },
                });
              }}
            >
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                actions.update.mutate({ archived: !archived });
              }}
            >
              {archived ? "Unarchive" : "Archive"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-danger"
              onSelect={() => {
                setConfirmDelete(true);
              }}
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{song.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the lyrics, every version, its takes, mixes and the co-writer chat. The
              beat stays in your library. Archive it instead if you only want it out of the way.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                actions.remove.mutate(undefined, {
                  onSuccess: () => {
                    notifySuccess("Song deleted.");
                  },
                });
              }}
            >
              Delete song
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
