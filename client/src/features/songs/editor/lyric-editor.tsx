import { ArrowDown, ArrowUp, Ellipsis, Plus, Trash2 } from "lucide-react";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { detectScript } from "@barz/shared/engine";
import { SECTION_TYPES, type Draft, type Section, type SectionType } from "@barz/shared";
import {
  useTransport,
  useTransportFrame,
  useTransportState,
} from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { useBarClock } from "@/shared/studio/bar-clock-context";
import { barIdAtSeconds, barStartSeconds, type BarClock } from "@/shared/studio/draft-bars";
import { useStudioSlots } from "@/shared/studio/slots";
import { useStudio } from "@/shared/studio/studio-context";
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
import { PasteLyricsDialog } from "../components/paste-lyrics-dialog";
import {
  appendBar,
  deleteBar,
  deleteSection,
  findBar,
  insertSection,
  mergeWithPrevious,
  moveBar,
  moveSection,
  pasteAtEnd,
  pasteLines,
  splitBar,
  updateSection,
} from "../lib/editor-ops";
import { SECTION_TYPE_LABELS, sectionTitle } from "@/shared/studio/section-title";
import { useSongEditor } from "../studio/song-editor-context";

const LINE_BREAK = /[\r\n]/u;

// FR-SONG-17: each bar picks its direction from its own script; it is never stored.
function directionOf(text: string): { dir: "ltr" | "rtl" | "auto"; lang?: string } {
  const script = detectScript(text);
  if (script === "urdu") {
    return { dir: "rtl", lang: "ur" };
  }
  return { dir: script === "mixed" ? "auto" : "ltr" };
}

function isMod(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

function allBarIds(draft: Draft): string[] {
  return draft.sections.flatMap((section) => section.bars.map((bar) => bar.id));
}

// The bar under the playhead while the studio transport plays; null otherwise.
function usePlayingBarId(draft: Draft, clock: BarClock | null): string | null {
  const { status } = useTransportState();
  const [barId, setBarId] = useState<string | null>(null);
  useTransportFrame((seconds) => {
    setBarId(status === "playing" ? barIdAtSeconds(draft, seconds, clock) : null);
  });
  return status === "playing" ? barId : null;
}

function BarRow({
  barId,
  text,
  number,
  selected,
  playing,
  conflict,
  onSelect,
  register,
  onKeyDown,
  onChange,
  onPaste,
  placeholder,
  decor,
  meta,
  note,
  seekTitle,
  onCaret,
}: {
  barId: string;
  text: string;
  number: number;
  selected: boolean;
  playing: boolean;
  conflict: boolean;
  onSelect: (extend: boolean) => void;
  register: (element: HTMLTextAreaElement | null) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onChange: (text: string) => void;
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string | undefined;
  decor: ReactNode;
  meta: ReactNode;
  note: ReactNode;
  seekTitle: string | undefined;
  onCaret: (at: number) => void;
}) {
  const direction = directionOf(text);
  return (
    <li
      aria-current={playing ? "true" : undefined}
      data-playing={playing ? "" : undefined}
      className={cn(
        "group relative flex items-start gap-3 rounded-sm px-1",
        selected && "bg-selection",
        playing && !selected && "bg-raised",
      )}
    >
      {playing && (
        <span aria-hidden className="absolute inset-y-1 -left-2 w-1 rounded-full bg-ink" />
      )}
      <button
        type="button"
        aria-label={`Select bar ${String(number)}`}
        aria-pressed={selected}
        title={seekTitle}
        onClick={(event) => {
          onSelect(event.shiftKey);
        }}
        className={cn(
          "mt-1.5 min-h-8 min-w-8 shrink-0 rounded-sm text-right type-data text-ink-faint hover:text-ink",
          playing && "font-semibold text-ink",
        )}
      >
        {number}
      </button>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative">
          {decor}
          <textarea
            ref={register}
            data-bar-id={barId}
            rows={1}
            value={text}
            dir={direction.dir}
            lang={direction.lang}
            aria-label={`Bar ${String(number)}`}
            placeholder={placeholder}
            spellCheck={false}
            onChange={(event) => {
              onChange(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onSelect={(event) => {
              onCaret(event.currentTarget.selectionStart);
            }}
            className="relative z-[1] w-full resize-none overflow-hidden bg-transparent py-1 type-lyric text-ink outline-none [field-sizing:content] [unicode-bidi:plaintext] placeholder:text-ink-faint"
          />
        </div>
        {conflict && (
          <span className="type-label text-warning">
            Two versions: this is your copy. Edit or delete one.
          </span>
        )}
        {note}
      </div>
      {meta}
    </li>
  );
}

function SectionMenu({
  section,
  index,
  total,
  onChange,
}: {
  section: Section;
  index: number;
  total: number;
  onChange: (action: "up" | "down" | "delete" | { type: SectionType } | { label: string }) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [label, setLabel] = useState(section.label);
  if (renaming) {
    return (
      <input
        ref={(element) => {
          element?.focus();
        }}
        aria-label="Section name"
        value={label}
        maxLength={40}
        onChange={(event) => {
          setLabel(event.target.value);
        }}
        onBlur={() => {
          setRenaming(false);
          onChange({ label: label.trim() });
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "Escape") {
            event.currentTarget.blur();
          }
        }}
        className="min-h-9 rounded-sm border border-control bg-surface px-2 type-ui"
      />
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-dense" aria-label="Section menu">
          <Ellipsis aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() => {
            setRenaming(true);
          }}
        >
          Rename
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Change type</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {SECTION_TYPES.map((type) => (
              <DropdownMenuItem
                key={type}
                onSelect={() => {
                  onChange({ type });
                }}
              >
                {SECTION_TYPE_LABELS[type]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem
          disabled={index === 0}
          onSelect={() => {
            onChange("up");
          }}
        >
          <ArrowUp aria-hidden /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index === total - 1}
          onSelect={() => {
            onChange("down");
          }}
        >
          <ArrowDown aria-hidden /> Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-danger"
          onSelect={() => {
            onChange("delete");
          }}
        >
          <Trash2 aria-hidden /> Delete section
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LyricEditor() {
  const { state, dispatch, autosave, openVersionDialog, trackCaret } = useSongEditor();
  const studio = useStudio();
  const { BarDecor, BarMeta, BarNote } = useStudioSlots();
  const transport = useTransport();
  const { draft, caret, conflict_bar_ids: conflicts } = state;
  const clock = useBarClock();
  const playingBarId = usePlayingBarId(draft, clock);
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const [anchor, setAnchor] = useState<string | null>(null);
  const selectedIds = new Set(studio.selection?.bar_ids ?? []);

  useLayoutEffect(() => {
    if (caret === null) {
      return;
    }
    const element = inputs.current.get(caret.bar_id);
    if (element !== undefined) {
      element.focus();
      element.setSelectionRange(caret.at, caret.at);
    }
    dispatch({ type: "caret_placed" });
  }, [caret, dispatch]);

  useEffect(() => {
    const first = draft.sections[0]?.bars[0];
    if (
      draft.sections.length === 1 &&
      first?.text === "" &&
      first.id !== "" &&
      document.activeElement === document.body
    ) {
      inputs.current.get(first.id)?.focus();
    }
  }, [draft]);

  const select = (sectionId: string, barId: string, extend: boolean) => {
    const section = draft.sections.find((s) => s.id === sectionId);
    if (section === undefined) {
      return;
    }
    // A bar number is also a place on the beat: the shell's playhead moves there.
    const start = extend ? null : barStartSeconds(draft, barId, clock);
    if (start !== null) {
      transport.seek(start);
    }
    const ids = section.bars.map((bar) => bar.id);
    let chosen = [barId];
    if (extend && anchor !== null && ids.includes(anchor)) {
      const [from, to] = [ids.indexOf(anchor), ids.indexOf(barId)].sort((a, b) => a - b);
      chosen = ids.slice(from, (to ?? 0) + 1);
    } else {
      setAnchor(barId);
    }
    if (
      !extend &&
      studio.selection?.bar_ids.length === 1 &&
      studio.selection.bar_ids[0] === barId
    ) {
      studio.setSelection(null);
      return;
    }
    studio.setSelection({
      section_id: sectionId,
      bar_ids: chosen,
      texts: chosen.map((id) => section.bars.find((bar) => bar.id === id)?.text ?? ""),
    });
  };

  const focusNeighbour = (barId: string, direction: -1 | 1) => {
    const ids = allBarIds(draft);
    const target = ids[ids.indexOf(barId) + direction];
    if (target === undefined) {
      return false;
    }
    const element = inputs.current.get(target);
    element?.focus();
    const at = direction === -1 ? (element?.value.length ?? 0) : 0;
    element?.setSelectionRange(at, at);
    return true;
  };

  const onKeyDown =
    (sectionId: string, barId: string) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) {
        return;
      }
      const element = event.currentTarget;
      const start = element.selectionStart;
      const end = element.selectionEnd;
      const collapsed = start === end;

      if (isMod(event) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? "redo" : "undo" });
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "y") {
        event.preventDefault();
        dispatch({ type: "redo" });
        return;
      }
      if (isMod(event) && event.key === "Enter") {
        event.preventDefault();
        const result = insertSection(draft, sectionId, "verse");
        dispatch({ type: "apply", draft: result.draft, caret: result.caret });
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        const result = splitBar(draft, barId, start);
        dispatch({ type: "apply", draft: result.draft, caret: result.caret });
        return;
      }
      if (event.key === "Backspace" && collapsed && start === 0) {
        const place = findBar(draft, barId);
        if (place === null) {
          return;
        }
        if (place.bar.text === "" && place.section.bars.length > 1) {
          event.preventDefault();
          const result = deleteBar(draft, barId);
          dispatch({ type: "apply", draft: result.draft, caret: result.caret });
          return;
        }
        const merged = mergeWithPrevious(draft, barId);
        if (merged !== null) {
          event.preventDefault();
          dispatch({ type: "apply", draft: merged.draft, caret: merged.caret });
        }
        return;
      }
      if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        const direction = event.key === "ArrowUp" ? -1 : 1;
        const next = event.shiftKey
          ? moveSection(draft, sectionId, direction)
          : moveBar(draft, barId, direction);
        dispatch({ type: "apply", draft: next, caret: { bar_id: barId, at: start } });
        return;
      }
      if (event.key === "ArrowUp" && collapsed && start === 0 && focusNeighbour(barId, -1)) {
        event.preventDefault();
        return;
      }
      if (
        event.key === "ArrowDown" &&
        collapsed &&
        end === element.value.length &&
        focusNeighbour(barId, 1)
      ) {
        event.preventDefault();
        return;
      }
      if (event.key === "Escape") {
        if (studio.selection !== null) {
          studio.setSelection(null);
        } else {
          element.blur();
        }
        return;
      }
      if (isMod(event) && event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        openVersionDialog();
        return;
      }
      if (isMod(event) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        autosave.flush().catch(() => undefined);
      }
    };

  const applyPaste = (result: ReturnType<typeof pasteLines>) => {
    dispatch({ type: "apply", draft: result.draft, caret: result.caret });
    if (result.skipped > 0) {
      notifySuccess(
        `${String(result.skipped)} line${result.skipped === 1 ? " was" : "s were"} left out: the song is at its size limit.`,
      );
    }
  };

  const onPaste = (barId: string) => (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData("text/plain");
    if (!LINE_BREAK.test(text)) {
      return;
    }
    event.preventDefault();
    const result = pasteLines(
      draft,
      { bar_id: barId, at: event.currentTarget.selectionStart },
      text,
    );
    applyPaste(result);
  };

  const sectionAction =
    (section: Section) =>
    (action: "up" | "down" | "delete" | { type: SectionType } | { label: string }) => {
      if (action === "up" || action === "down") {
        dispatch({
          type: "apply",
          draft: moveSection(draft, section.id, action === "up" ? -1 : 1),
          caret: null,
        });
        return;
      }
      if (action === "delete") {
        dispatch({ type: "apply", draft: deleteSection(draft, section.id), caret: null });
        if (section.bars.some((bar) => bar.text.trim() !== "")) {
          notifySuccess("Section deleted. Press Ctrl+Z to bring it back.");
        }
        return;
      }
      dispatch({ type: "apply", draft: updateSection(draft, section.id, action), caret: null });
    };

  const numbers = new Map(allBarIds(draft).map((id, index) => [id, index + 1]));
  return (
    <div className="flex flex-col gap-8">
      {draft.sections.map((section, sectionIndex) => (
        <section
          key={section.id}
          aria-label={sectionTitle(draft, section)}
          className="flex flex-col gap-1"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 className="type-label uppercase tracking-wide text-ink-soft">
              {sectionTitle(draft, section)} ·{" "}
              {section.bars.filter((bar) => bar.text.trim() !== "").length} bars
            </h2>
            <SectionMenu
              section={section}
              index={sectionIndex}
              total={draft.sections.length}
              onChange={sectionAction(section)}
            />
          </header>
          <ol className="flex flex-col">
            {section.bars.map((bar) => {
              const number = numbers.get(bar.id) ?? 0;
              return (
                <BarRow
                  key={bar.id}
                  barId={bar.id}
                  text={bar.text}
                  number={number}
                  selected={selectedIds.has(bar.id)}
                  playing={bar.id === playingBarId}
                  seekTitle={
                    clock === null
                      ? undefined
                      : `Select bar ${String(number)} and move the playhead to it`
                  }
                  conflict={conflicts.has(bar.id)}
                  placeholder={number === 1 ? "Write your first bar…" : undefined}
                  register={(element) => {
                    if (element === null) {
                      inputs.current.delete(bar.id);
                    } else {
                      inputs.current.set(bar.id, element);
                    }
                  }}
                  onSelect={(extend) => {
                    select(section.id, bar.id, extend);
                  }}
                  onChange={(text) => {
                    dispatch({ type: "type", bar_id: bar.id, text, now: Date.now() });
                  }}
                  onKeyDown={onKeyDown(section.id, bar.id)}
                  onPaste={onPaste(bar.id)}
                  onCaret={(at) => {
                    trackCaret({ bar_id: bar.id, at });
                  }}
                  decor={
                    BarDecor === undefined ? null : (
                      <Suspense fallback={null}>
                        <BarDecor section_id={section.id} bar_id={bar.id} text={bar.text} />
                      </Suspense>
                    )
                  }
                  meta={
                    BarMeta === undefined ? null : (
                      <Suspense fallback={null}>
                        <BarMeta section_id={section.id} bar_id={bar.id} text={bar.text} />
                      </Suspense>
                    )
                  }
                  note={
                    BarNote === undefined ? null : (
                      <Suspense fallback={null}>
                        <BarNote section_id={section.id} bar_id={bar.id} text={bar.text} />
                      </Suspense>
                    )
                  }
                />
              );
            })}
          </ol>
          {section.bars.length === 0 && (
            <Button
              variant="link"
              size="dense"
              className="self-start"
              onClick={() => {
                const result = appendBar(draft, section.id);
                dispatch({ type: "apply", draft: result.draft, caret: result.caret });
              }}
            >
              Write a bar
            </Button>
          )}
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        <AddSection
          onAdd={(type) => {
            const last = draft.sections.at(-1)?.id ?? null;
            const result = insertSection(draft, last, type);
            dispatch({ type: "apply", draft: result.draft, caret: result.caret });
          }}
        />
        <PasteLyricsDialog
          onPaste={(text) => {
            applyPaste(pasteAtEnd(draft, text));
          }}
        />
      </div>
    </div>
  );
}

function AddSection({ onAdd }: { onAdd: (type: SectionType) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="dense" className="self-start">
          <Plus aria-hidden /> Section
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {SECTION_TYPES.map((type) => (
          <DropdownMenuItem
            key={type}
            onSelect={() => {
              onAdd(type);
            }}
          >
            {SECTION_TYPE_LABELS[type]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
