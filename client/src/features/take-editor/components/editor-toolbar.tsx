import {
  Copy,
  Maximize2,
  Pause,
  Play,
  Redo2,
  Repeat2,
  Scissors,
  Square,
  Timer,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import { SNAP_CHOICES, type SnapChoice } from "../lib/snap";

const SNAP_LABELS: Record<SnapChoice, string> = {
  off: "Off",
  "1/4": "1/4",
  "1/8": "1/8",
  "1/16": "1/16",
};

export interface EditorAction {
  readonly run: () => void;
  readonly enabled: boolean;
}

export type EditorActionName =
  "split" | "remove" | "duplicate" | "mute" | "undo" | "redo" | "play" | "stop" | "loop";

export type EditorActions = Readonly<Record<EditorActionName, EditorAction>>;

function Tool({
  icon: Icon,
  label,
  hint,
  action,
  pressed,
  showLabel = false,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  action: EditorAction;
  pressed?: boolean;
  showLabel?: boolean;
}) {
  return (
    <Button
      variant={pressed === true ? "ink" : "ghost"}
      size={showLabel ? "dense" : "icon-dense"}
      className={cn("disabled:bg-transparent", showLabel && "px-2")}
      aria-label={label}
      title={hint === undefined ? label : `${label} (${hint})`}
      disabled={!action.enabled}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      onClick={action.run}
    >
      <Icon aria-hidden />
      {showLabel && label}
    </Button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-0.5 border-r border-line pr-2 last:border-r-0"
    >
      {children}
    </div>
  );
}

export function EditorToolbar({
  actions,
  playing,
  looping,
  muted,
  snap,
  snapAvailable,
  onSnap,
  onZoomIn,
  onZoomOut,
  onFit,
  offBeatCount,
  onFixTiming,
  readout,
}: {
  actions: EditorActions;
  playing: boolean;
  looping: boolean;
  muted: boolean;
  snap: SnapChoice;
  snapAvailable: boolean;
  onSnap: (snap: SnapChoice) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  // Bars the take's analysis measured clearly early or late; none hides the tool.
  offBeatCount: number;
  onFixTiming: () => void;
  readout: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Edit tools"
      className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-y border-line bg-surface px-3 py-1.5"
      // A click leaves the focus where it was, so Space keeps playing instead of repeating the tool.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      <Group label="Playback">
        <Tool
          icon={playing ? Pause : Play}
          label={playing ? "Pause" : "Play"}
          hint="Space"
          action={actions.play}
        />
        <Tool icon={Square} label="Stop" hint="Enter" action={actions.stop} />
        <Tool icon={Repeat2} label="Loop" hint="L" action={actions.loop} pressed={looping} />
        <span className="min-w-44 px-2">{readout}</span>
      </Group>
      <Group label="Region">
        <Tool icon={Scissors} label="Split" hint="S" action={actions.split} showLabel />
        <Tool icon={Trash2} label="Delete" hint="Delete" action={actions.remove} showLabel />
        <Tool icon={Copy} label="Duplicate" hint="D" action={actions.duplicate} />
        <Tool
          icon={muted ? VolumeX : Volume2}
          label={muted ? "Unmute region" : "Mute region"}
          hint="M"
          action={actions.mute}
          pressed={muted}
        />
      </Group>
      <Group label="History">
        <Tool icon={Undo2} label="Undo" hint="Ctrl+Z" action={actions.undo} />
        <Tool icon={Redo2} label="Redo" hint="Ctrl+Shift+Z" action={actions.redo} />
      </Group>
      <div className="flex items-center gap-1.5 border-r border-line pr-2">
        <span className="type-label" id="snap-label">
          Snap
        </span>
        <ToggleGroup
          type="single"
          aria-labelledby="snap-label"
          className="flex-nowrap gap-0"
          disabled={!snapAvailable}
          value={snap}
          onValueChange={(value) => {
            const choice = SNAP_CHOICES.find((item) => item === value);
            if (choice !== undefined) onSnap(choice);
          }}
        >
          {SNAP_CHOICES.map((choice) => (
            <ToggleGroupItem key={choice} value={choice} look="plain" className="h-8 type-data">
              {SNAP_LABELS[choice]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <Group label="Zoom">
        <Tool icon={ZoomOut} label="Zoom out" hint="−" action={{ run: onZoomOut, enabled: true }} />
        <Tool icon={ZoomIn} label="Zoom in" hint="+" action={{ run: onZoomIn, enabled: true }} />
        <Tool
          icon={Maximize2}
          label="Fit the take"
          hint="F"
          action={{ run: onFit, enabled: true }}
        />
      </Group>
      {offBeatCount > 0 && (
        <Button
          variant="secondary"
          size="dense"
          title="Cuts out the bars the analysis found early or late and moves each one in line with the rest of the take"
          onClick={onFixTiming}
        >
          <Timer aria-hidden />
          Fix timing · {offBeatCount} {offBeatCount === 1 ? "bar" : "bars"}
        </Button>
      )}
    </div>
  );
}
