import { Archive, ArchiveRestore, Copy, Download, Ellipsis, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Draft, SongDetail } from "@barz/shared";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { notifySuccess } from "@/shared/ui/notify";
import { useCopySong, useDeleteSong, useUpdateSong } from "../api/use-song-mutations";
import { draftAsText } from "../lib/editor-ops";
import { sectionTitle } from "@/shared/studio/section-title";

const FILE_NAME_UNSAFE = /[\\/:*?"<>|]+/gu;

// NFR-PRIV-06: built in the browser from the loaded draft; nothing goes to the server.
function downloadLyrics(title: string, draft: Draft): void {
  const text = draftAsText(title, draft, (section) => sectionTitle(draft, section));
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title.replace(FILE_NAME_UNSAFE, " ").trim() || "lyrics"}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

export function SongMenu({
  song,
  draft,
  flushDraft,
}: {
  song: SongDetail;
  draft: Draft;
  flushDraft: () => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const update = useUpdateSong(song.id);
  const copy = useCopySong();
  const remove = useDeleteSong();
  const archived = song.archived_at !== null;

  const duplicate = async () => {
    await flushDraft().catch(() => undefined);
    copy.mutate(song.id, {
      onSuccess: (created) => {
        notifySuccess("Copied. You're in the copy now.");
        void navigate(`/songs/${created.id}/write`);
      },
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Song menu">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void duplicate()}>
            <Copy aria-hidden /> Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              update.mutate(
                { archived: !archived },
                {
                  onSuccess: () => {
                    notifySuccess(
                      archived ? "Back in your songs." : "Archived. It stays editable.",
                    );
                  },
                },
              );
            }}
          >
            {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {archived ? "Unarchive" : "Archive"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              downloadLyrics(song.title, draft);
            }}
          >
            <Download aria-hidden /> Download lyrics (.txt)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-danger"
            onSelect={() => {
              setConfirmDelete(true);
            }}
          >
            <Trash2 aria-hidden /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{song.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the lyrics, every version, its takes, mixes and the co-writer chat. The
              beat stays in your library. If you only want it out of the way, archive it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                remove.mutate(song.id, {
                  onSuccess: () => {
                    notifySuccess("Song deleted.");
                    void navigate("/");
                  },
                });
              }}
            >
              Delete song
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
