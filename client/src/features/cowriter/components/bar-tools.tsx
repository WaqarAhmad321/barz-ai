import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  DIRECTIONS_MAX,
  INSTRUCTION_MAX,
  LANGUAGE_MIX_OPTIONS,
  LINE_TOOLS,
  TITLE_DIRECTIONS_MAX,
  TITLE_DIRECTIONS_MIN,
  WRITER_TOOLS,
  type AiTool,
  type ToolOptions,
  type ToolRunRequest,
} from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useStudio } from "@/shared/studio/studio-context";
import { Button } from "@/shared/ui/button";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { Input } from "@/shared/ui/input";
import { useSuggestionActions } from "../api/use-suggestion-actions";
import { useWriterRun } from "../api/use-writer-run";
import { barRange, toolsFor, type ToolChoice } from "../lib/tools";
import { WriterProgress } from "./writer-progress";

const MIX_LABELS: Record<(typeof LANGUAGE_MIX_OPTIONS)[number], string> = {
  match: "Match my mix",
  more_urdu: "More Urdu",
  more_english: "More English",
};

const optionsForm = z.object({
  directions: z.coerce.number().int(),
  language_mix: z.enum(LANGUAGE_MIX_OPTIONS),
  keep_end_rhyme: z.boolean(),
  instruction: z.string().max(INSTRUCTION_MAX, `At most ${String(INSTRUCTION_MAX)} characters.`),
});
type OptionsForm = z.infer<typeof optionsForm>;

function directionRange(choice: ToolChoice): number[] {
  const [min, max] =
    choice.tool === "titles" ? [TITLE_DIRECTIONS_MIN, TITLE_DIRECTIONS_MAX] : [1, DIRECTIONS_MAX];
  return Array.from({ length: max - min + 1 }, (_, offset) => min + offset);
}

function defaultDirections(choice: ToolChoice): number {
  if (choice.tool === "titles") return 6;
  if (
    choice.tool === "verse" ||
    choice.tool === "chorus" ||
    choice.tool === "bridge" ||
    choice.tool === "structure"
  ) {
    return 2;
  }
  return 3;
}

const SINGLE_ANSWER_TOOLS = new Set(["feedback", "flow_feedback"]);

// The writer loop's card sits on the page where the verse will land when the page offers a
// place (the Write paper beside the margin co-writer); otherwise it stays in the tool's form.
function onPage(card: ReactNode, target: HTMLElement | null): ReactNode {
  return target === null ? card : createPortal(card, target);
}

function ToolOptionsPanel({
  choice,
  onCancel,
  onDone,
}: {
  choice: ToolChoice;
  onCancel: () => void;
  onDone: (suggestionId: string) => void;
}) {
  const studio = useStudio();
  const { run } = useSuggestionActions();
  const writer = useWriterRun((suggestion) => {
    onDone(suggestion.id);
  });
  const streamed = WRITER_TOOLS.has(choice.tool);
  const lineTool = LINE_TOOLS.has(choice.tool);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(optionsForm),
    defaultValues: {
      directions: defaultDirections(choice),
      language_mix: "match" as const,
      keep_end_rhyme: lineTool,
      instruction: "",
    },
  });
  const bars =
    choice.target.bar_ids === undefined ? "" : barRange(studio.draft, choice.target.bar_ids);

  function submit(values: OptionsForm) {
    const options: ToolOptions = {
      language_mix: values.language_mix,
      ...(SINGLE_ANSWER_TOOLS.has(choice.tool) ? {} : { directions: values.directions }),
      ...(lineTool ? { keep_end_rhyme: values.keep_end_rhyme } : {}),
      ...(values.instruction.trim() === "" ? {} : { instruction: values.instruction.trim() }),
    };
    const request: ToolRunRequest = { tool: choice.tool, target: choice.target, options };
    if (streamed) {
      void writer.start(request);
      return;
    }
    run.mutate(request, {
      onSuccess: (suggestion) => {
        onDone(suggestion.id);
      },
    });
  }

  return (
    <form
      aria-label={`${choice.label} options`}
      className="grid gap-3 rounded-md border border-line bg-surface p-3"
      onSubmit={(event) => void handleSubmit(submit)(event)}
    >
      <p className="type-ui text-ink">
        {choice.label}
        {bars === "" ? "" : ` · ${bars}`}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {!SINGLE_ANSWER_TOOLS.has(choice.tool) && (
          <label className="grid gap-1">
            <span className="type-label text-ink-soft">Directions</span>
            <select className={nativeSelectClass} {...register("directions")}>
              {directionRange(choice).map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Language</span>
          <select className={nativeSelectClass} {...register("language_mix")}>
            {LANGUAGE_MIX_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {MIX_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {lineTool && (
        <label className="flex items-center gap-2 type-body text-ink">
          <input type="checkbox" className="size-4 accent-ink" {...register("keep_end_rhyme")} />
          Keep the end rhyme
        </label>
      )}
      <label className="grid gap-1">
        <span className="type-label text-ink-soft">Anything to add? (optional)</span>
        <Input
          {...register("instruction")}
          placeholder="More about the street, less about money"
          aria-invalid={errors.instruction !== undefined}
          aria-describedby={errors.instruction === undefined ? undefined : "tool-instruction-error"}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
        />
        {errors.instruction !== undefined && (
          <span id="tool-instruction-error" className="type-label text-danger">
            {errors.instruction.message}
          </span>
        )}
      </label>
      {writer.state !== null &&
        onPage(
          <WriterProgress state={writer.state} label={choice.label} onStop={writer.stop} />,
          studio.page_card_target,
        )}
      {writer.state?.phase === "failed" && writer.state.error !== null && (
        <p role="alert" className="type-body text-danger">
          {writer.state.error}
        </p>
      )}
      {writer.state?.phase === "stopped" && (
        <p role="status" className="type-body text-ink-soft">
          Stopped. Nothing was added to your song.
        </p>
      )}
      {run.error !== null && (
        <p role="alert" className="type-body text-danger">
          {messageForError(toApiError(run.error))}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="dense" disabled={run.isPending || writer.running}>
          {run.isPending || writer.running ? "Writing…" : "Run"}
        </Button>
        <Button type="button" variant="ghost" size="dense" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// Bar tools act on the bars selected in the editor; song tools work with nothing selected.
export function BarTools({
  initialTool,
  onResult,
}: {
  initialTool: AiTool | null;
  onResult: (suggestionId: string) => void;
}) {
  const studio = useStudio();
  const choices = toolsFor(studio.selection);
  const [chosen, setChosen] = useState<string | null>(
    () => choices.find((candidate) => candidate.tool === initialTool)?.key ?? null,
  );
  const choice = choices.find((candidate) => candidate.key === chosen) ?? null;
  return (
    <div className="grid gap-2">
      <div role="toolbar" aria-label="Co-writer tools" className="flex flex-wrap gap-1.5">
        {choices.map((candidate) => (
          <Button
            key={candidate.key}
            variant={candidate.key === chosen ? "secondary" : "ghost"}
            size="dense"
            aria-pressed={candidate.key === chosen}
            onClick={() => {
              setChosen(candidate.key === chosen ? null : candidate.key);
            }}
          >
            {candidate.label}
          </Button>
        ))}
      </div>
      {studio.selection === null && (
        <p className="type-label text-ink-soft">
          Select bars in the editor for Rewrite, Punch up and more.
        </p>
      )}
      {choice !== null && (
        <ToolOptionsPanel
          key={`${choice.key}:${JSON.stringify(choice.target)}`}
          choice={choice}
          onCancel={() => {
            setChosen(null);
          }}
          onDone={(suggestionId) => {
            setChosen(null);
            onResult(suggestionId);
          }}
        />
      )}
    </div>
  );
}
