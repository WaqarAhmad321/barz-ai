import { ChevronDown } from "lucide-react";
import { SONG_STATUSES, type SongDetail, type SongStatus } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { notifySuccess } from "@/shared/ui/notify";
import { useUpdateSong } from "../api/use-song-mutations";
import { STATUS_LABELS, finishedNotice } from "@/shared/lib/song-status";

function isStatus(value: string): value is SongStatus {
  return SONG_STATUSES.some((status) => status === value);
}

export function StatusMenu({ song }: { song: SongDetail }) {
  const update = useUpdateSong(song.id);
  const choose = (status: SongStatus) => {
    if (status === song.status && song.status_source === "artist") {
      return;
    }
    update.mutate(
      { status },
      {
        onSuccess: (result) => {
          if (status !== "finished") {
            return;
          }
          notifySuccess(finishedNotice(result.finished_version_id));
        },
      },
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="dense"
          aria-label={`Status: ${STATUS_LABELS[song.status].label}`}
        >
          {STATUS_LABELS[song.status].label}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>Where this song is</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={song.status}
          onValueChange={(value) => {
            if (isStatus(value)) {
              choose(value);
            }
          }}
        >
          {SONG_STATUSES.map((status) => (
            <DropdownMenuRadioItem
              key={status}
              value={status}
              className="flex-col items-start gap-0.5"
            >
              <span className="type-ui text-ink">{STATUS_LABELS[status].label}</span>
              <span className="type-label text-ink-soft">{STATUS_LABELS[status].line}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
