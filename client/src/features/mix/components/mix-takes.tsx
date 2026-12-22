import { Plus, Star } from "lucide-react";
import type { Take } from "@barz/shared";
import { Button } from "@/shared/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { ROLE_LABELS } from "../lib/console-strips";
import type { StarredOutside } from "../lib/mix-takes";

// Says a starred take isn't in the mix, with one button to use it.
export function StarredTakeNotices({
  starred,
  nameOf,
  busy,
  onUse,
}: {
  readonly starred: readonly StarredOutside[];
  readonly nameOf: (takeId: string) => string;
  readonly busy: boolean;
  readonly onUse: (item: StarredOutside) => void;
}) {
  if (starred.length === 0) return null;
  return (
    <ul aria-label="Starred takes not in this mix" className="mt-4 grid gap-2">
      {starred.map((item) => (
        <li
          key={item.take.id}
          className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-raised p-3 type-body text-ink"
        >
          <Star aria-hidden className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            {item.take.name} is your starred {ROLE_LABELS[item.take.role].toLowerCase()} take, but
            {item.track === null
              ? " it isn't in this mix."
              : ` this mix uses ${nameOf(item.track.take_id)}.`}
          </span>
          <Button
            size="dense"
            disabled={busy}
            onClick={() => {
              onUse(item);
            }}
          >
            Use {item.take.name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

// Puts a ready take that has no strip yet into the mix.
export function AddTake({
  takes,
  noTracks,
  busy,
  onAdd,
}: {
  readonly takes: readonly Take[];
  readonly noTracks: boolean;
  readonly busy: boolean;
  readonly onAdd: (takeId: string) => void;
}) {
  if (takes.length === 0 && !noTracks) return null;
  return (
    <section
      aria-label="Add a take"
      className="grid w-72 shrink-0 content-start gap-3 rounded-md border border-dashed border-line p-3"
    >
      <span className="flex items-center gap-2 type-label text-ink">
        <Plus aria-hidden className="size-4 text-ink-soft" />
        Add a take
      </span>
      {noTracks && (
        <p className="type-body text-ink-soft">
          {takes.length === 0
            ? "No vocal in this mix, and no take is ready. Record one first."
            : "No vocal in this mix. Pick a take to bring one in."}
        </p>
      )}
      {takes.length > 0 && (
        <Select value="" disabled={busy} onValueChange={onAdd}>
          <SelectTrigger aria-label="Take to add">
            <SelectValue placeholder="Pick a take" />
          </SelectTrigger>
          <SelectContent>
            {takes.map((take) => (
              <SelectItem key={take.id} value={take.id}>
                {take.name} · {ROLE_LABELS[take.role]}
                {take.is_best ? " · starred" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </section>
  );
}
