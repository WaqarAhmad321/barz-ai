import { customEntry } from "@barz/shared";
import { X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

export function CustomEntries({
  label,
  entries,
  max,
  onChange,
  disabled = false,
}: {
  label: string;
  entries: readonly string[];
  max: number;
  onChange: (entries: string[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const full = entries.length >= max;

  const add = () => {
    const parsed = customEntry.safeParse(text);
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? "That doesn't look right.");
      return;
    }
    const lowered = parsed.data.toLocaleLowerCase();
    if (entries.some((entry) => entry.toLocaleLowerCase() === lowered)) {
      setProblem("Already added.");
      return;
    }
    onChange([...entries, parsed.data]);
    setText("");
    setProblem(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={text}
          disabled={full || disabled}
          maxLength={60}
          aria-invalid={problem === null ? undefined : true}
          aria-describedby={`${id}-help`}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
          onKeyDown={onKeyDown}
        />
        <Button variant="secondary" disabled={full || disabled || text.trim() === ""} onClick={add}>
          Add
        </Button>
      </div>
      <p id={`${id}-help`} className={problem === null ? "type-label" : "type-label text-danger"}>
        {problem ?? (full ? `You can add up to ${max}.` : `${entries.length} of ${max} added`)}
      </p>
      {entries.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`${label}, added`}>
          {entries.map((entry) => (
            <li
              key={entry}
              className="flex h-9 items-center gap-1 rounded-full border border-control bg-surface pr-1 pl-4 type-ui"
            >
              {entry}
              <Button
                variant="ghost"
                size="icon-dense"
                aria-label={`Remove ${entry}`}
                onClick={() => {
                  onChange(entries.filter((item) => item !== entry));
                }}
              >
                <X aria-hidden strokeWidth={1.75} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
