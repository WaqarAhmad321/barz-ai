import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { Take, TakeAnalysis } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { secondsPerBeat } from "@/shared/audio/musical-time";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { barSeconds, type BarClock } from "@/shared/studio/draft-bars";
import { Button } from "@/shared/ui/button";
import { Slider } from "@/shared/ui/slider";
import { useSaveEdit } from "../api/use-save-edit";
import { bouncePlan } from "../lib/bounce-plan";
import { commit, redo, startHistory, undo, type EditHistory } from "../lib/edit-history";
import {
  createEdit,
  deleteRegion,
  duplicateRegion,
  findRegion,
  inTimeOrder,
  moveRegion,
  regionEnd,
  setRegionGain,
  splitRegion,
  toggleRegionMute,
  topRegionAt,
  trimEnd,
  trimStart,
  type Edit,
} from "../lib/edit-model";
import { fixableBars, fixTiming, offBeatBars } from "../lib/fix-timing";
import { EditorPlayer, type PlayerLane } from "../lib/editor-player";
import { EDIT_SAMPLE_RATE } from "../lib/schedule";
import type { SnapChoice } from "../lib/snap";
import { usePlayerFrame, usePlayerState } from "../lib/use-player";
import { formatPlace } from "../lib/view";
import { summarize } from "../lib/wave-summary";
import { EditorTimeline, type TimelineControls } from "./editor-timeline";
import { EditorToolbar, type EditorActions } from "./editor-toolbar";
import { LeaveGuard } from "./leave-guard";
import { RegionPanel } from "./region-panel";
import { SavedNotice } from "./saved-notice";

const SCOPE = "Take editor";
const NUDGE_MS = 10;
const FINE_NUDGE_MS = 1;
const LOOP_BARS = 2;
const LOOP_SECONDS = 8;
const TAIL_SECONDS = 10;
const MAX_TAKE_SECONDS = 600;
const SAMPLES_PER_MS = EDIT_SAMPLE_RATE / 1000;

// The timeline runs from the beat's start (or the take's, in a count-in) to the end of the beat,
// with some room after the take; never past the longest take the server accepts.
function openEdit(take: Take, vocal: AudioBuffer, beat: AudioBuffer | null): Edit {
  const span = { start: take.offset_ms * SAMPLES_PER_MS, length: vocal.length };
  const start = Math.min(0, span.start);
  const takeEnd = span.start + span.length;
  const wanted = Math.max(
    Math.round((beat?.duration ?? 0) * EDIT_SAMPLE_RATE),
    takeEnd + TAIL_SECONDS * EDIT_SAMPLE_RATE,
  );
  const end = Math.max(takeEnd, Math.min(wanted, start + MAX_TAKE_SECONDS * EDIT_SAMPLE_RATE));
  return createEdit(span, { start, end });
}

function LaneLevel({
  label,
  player,
  lane,
  initial,
}: {
  label: string;
  player: EditorPlayer;
  lane: PlayerLane;
  initial: number;
}) {
  const [level, setLevel] = useState(initial);
  return (
    <div className="flex flex-col justify-center gap-2.5 px-3">
      <span className="type-label font-semibold text-ink">{label}</span>
      <Slider
        thumbLabels={[`${label} volume`]}
        min={0}
        max={1}
        step={0.01}
        value={[level]}
        onValueChange={([next]) => {
          if (next !== undefined) {
            setLevel(next);
            player.setLevel(lane, next);
          }
        }}
      />
    </div>
  );
}

function PositionReadout({ player, clock }: { player: EditorPlayer; clock: BarClock | null }) {
  const text = useRef<HTMLSpanElement>(null);
  usePlayerFrame(player, (seconds) => {
    if (text.current !== null) {
      text.current.textContent = formatPlace(seconds, clock);
    }
  });
  return (
    <span
      ref={text}
      data-testid="editor-position"
      className="type-data whitespace-nowrap text-ink"
    />
  );
}

export function TakeEditor({
  songId,
  take,
  vocal,
  beat,
  clock,
  analysis,
}: {
  songId: string;
  take: Take;
  vocal: AudioBuffer;
  beat: AudioBuffer | null;
  clock: BarClock | null;
  analysis: TakeAnalysis | null;
}) {
  const [history, setHistory] = useState<EditHistory>(() =>
    startHistory(openEdit(take, vocal, beat)),
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [preview, setPreview] = useState<Edit | null>(null);
  const [snap, setSnap] = useState<SnapChoice>(clock === null ? "off" : "1/16");
  const [savedEdit, setSavedEdit] = useState<Edit>(history.present);
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const [player] = useState(() => new EditorPlayer());
  const controls = useRef<TimelineControls | null>(null);
  const attempt = useRef<{ edit: Edit; key: string } | null>(null);
  const { save, step } = useSaveEdit(songId, take, vocal);
  const { playing, loop } = usePlayerState(player);

  const edit = history.present;
  const segments = useMemo(() => bouncePlan(edit), [edit]);
  const offBeat = useMemo(
    () =>
      analysis === null || take.beat_id === null
        ? []
        : offBeatBars(analysis, summarize(vocal.getChannelData(0)), vocal.length),
    [analysis, take.beat_id, vocal],
  );
  const fixable = useMemo(() => fixableBars(edit, offBeat), [edit, offBeat]);
  const selected = findRegion(edit, selectedId);
  const unsaved = edit !== savedEdit;

  useEffect(() => {
    player.setAudio(vocal, beat);
    player.setRange(edit.bounds.start / EDIT_SAMPLE_RATE, edit.bounds.end / EDIT_SAMPLE_RATE);
  }, [player, vocal, beat, edit.bounds]);
  useEffect(() => {
    player.setSegments(segments);
  }, [player, segments]);
  useEffect(() => {
    player.seek(edit.take.start / EDIT_SAMPLE_RATE);
    return () => {
      player.dispose();
    };
  }, [player, edit.take]);

  const apply = (next: Edit) => {
    setHistory((current) => commit(current, next));
  };
  const change = (make: (id: number) => Edit) => () => {
    if (selected !== null) {
      apply(make(selected.id));
    }
  };
  const playheadSample = () => Math.round(player.position() * EDIT_SAMPLE_RATE);

  const split = () => {
    const at = playheadSample();
    const under =
      selected !== null && at > selected.start && at < regionEnd(selected)
        ? selected
        : topRegionAt(edit, at);
    const result = under === null ? null : splitRegion(edit, under.id, at);
    if (result !== null) {
      apply(result.edit);
      setSelectedId(result.right_id);
    }
  };
  const remove = () => {
    if (selected !== null) {
      apply(deleteRegion(edit, selected.id));
      setSelectedId(null);
    }
  };
  const duplicate = () => {
    const result = selected === null ? null : duplicateRegion(edit, selected.id);
    if (result !== null) {
      apply(result.edit);
      setSelectedId(result.copy_id);
    }
  };
  const nudge = (ms: number) => {
    if (selected === null) {
      const stepSeconds = clock === null ? 0.1 : secondsPerBeat(clock.bpm) / 4;
      player.seek(player.position() + Math.sign(ms) * stepSeconds);
      return;
    }
    apply(moveRegion(edit, selected.id, selected.start + ms * SAMPLES_PER_MS));
  };
  const selectNeighbour = (direction: 1 | -1) => {
    const regions = inTimeOrder(edit);
    const index = regions.findIndex((region) => region.id === selectedId);
    const next =
      regions[index === -1 ? (direction > 0 ? 0 : regions.length - 1) : index + direction];
    if (next !== undefined) {
      setSelectedId(next.id);
      player.seek(next.start / EDIT_SAMPLE_RATE);
    }
  };
  const toggleLoop = () => {
    if (loop !== null) {
      player.setLoop(null);
      return;
    }
    const position = player.position();
    const length = clock === null ? LOOP_SECONDS : LOOP_BARS * barSeconds(clock.bpm);
    const origin = clock?.origin_seconds ?? 0;
    const start =
      origin + Math.floor((position - origin) / (length / LOOP_BARS)) * (length / LOOP_BARS);
    player.setLoop(
      selected === null
        ? { start: Math.max(0, start), end: Math.max(0, start) + length }
        : {
            start: Math.max(0, selected.start / EDIT_SAMPLE_RATE),
            end: regionEnd(selected) / EDIT_SAMPLE_RATE,
          },
    );
  };
  const togglePlay = () => {
    if (player.getSnapshot().playing) {
      player.pause();
    } else {
      void player.play();
    }
  };

  const always = (run: () => void) => ({ run, enabled: true });
  const onRegion = (run: () => void) => ({ run, enabled: selected !== null });
  const actions: EditorActions = {
    play: always(togglePlay),
    stop: always(() => {
      player.stop();
    }),
    loop: always(toggleLoop),
    split: always(split),
    remove: onRegion(remove),
    duplicate: onRegion(duplicate),
    mute: onRegion(change((id) => toggleRegionMute(edit, id))),
    undo: {
      run: () => {
        setHistory(undo);
      },
      enabled: history.past.length > 0,
    },
    redo: {
      run: () => {
        setHistory(redo);
      },
      enabled: history.future.length > 0,
    },
  };

  const key = (keys: string, description: string, handler: () => void) => ({
    keys,
    scope: SCOPE,
    description,
    handler,
  });
  useShortcut(key("space", "Play or pause the edit", togglePlay));
  useShortcut(key("enter", "Stop and go back to where it started", actions.stop.run));
  useShortcut(key("l", "Loop the region, or two bars at the playhead", toggleLoop));
  useShortcut(key("s", "Split at the playhead", split));
  useShortcut(key("delete", "Delete the region", remove));
  useShortcut(key("backspace", "Delete the region", remove));
  useShortcut(key("d", "Duplicate the region", duplicate));
  useShortcut(key("m", "Mute or unmute the region", actions.mute.run));
  useShortcut(key("mod+z", "Undo", actions.undo.run));
  useShortcut(key("mod+shift+z", "Redo", actions.redo.run));
  useShortcut(
    key("arrowleft", "Move the region 10 ms earlier", () => {
      nudge(-NUDGE_MS);
    }),
  );
  useShortcut(
    key("arrowright", "Move the region 10 ms later", () => {
      nudge(NUDGE_MS);
    }),
  );
  useShortcut(
    key("shift+arrowleft", "Move the region 1 ms earlier", () => {
      nudge(-FINE_NUDGE_MS);
    }),
  );
  useShortcut(
    key("shift+arrowright", "Move the region 1 ms later", () => {
      nudge(FINE_NUDGE_MS);
    }),
  );
  useShortcut(
    key("arrowup", "Choose the region before", () => {
      selectNeighbour(-1);
    }),
  );
  useShortcut(
    key("arrowdown", "Choose the region after", () => {
      selectNeighbour(1);
    }),
  );
  useShortcut(
    key(
      "[",
      "Trim the region's start to the playhead",
      change((id) => trimStart(edit, id, playheadSample())),
    ),
  );
  useShortcut(
    key(
      "]",
      "Trim the region's end to the playhead",
      change((id) => trimEnd(edit, id, playheadSample())),
    ),
  );
  const zoomIn = () => controls.current?.zoom(1);
  const zoomOut = () => controls.current?.zoom(-1);
  const fit = () => controls.current?.fit();
  useShortcut({ keys: "=", scope: SCOPE, description: "Zoom in", handler: zoomIn });
  useShortcut({ keys: "+", scope: SCOPE, description: "Zoom in", handler: zoomIn });
  useShortcut({ keys: "-", scope: SCOPE, description: "Zoom out", handler: zoomOut });
  useShortcut({
    keys: "f",
    scope: SCOPE,
    description: "Fit the take in the window",
    handler: fit,
  });
  useShortcut(
    key("escape", "Choose no region", () => {
      setSelectedId(null);
    }),
  );

  const onSave = () => {
    // A retry of the same edit keeps its key, so a lost answer can't leave two takes behind.
    if (attempt.current?.edit !== edit) {
      attempt.current = { edit, key: crypto.randomUUID() };
    }
    save.mutate(
      { edit, key: attempt.current.key },
      {
        onSuccess: (created) => {
          attempt.current = null;
          setSavedEdit(edit);
          setSaved({ id: created.id, name: created.name });
        },
      },
    );
  };

  const shown = preview ?? edit;
  return (
    <section aria-label="Take editor" className="flex h-full min-h-[420px] flex-col bg-surface">
      <header className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-2.5">
        <Button asChild variant="ghost" size="icon-dense">
          <Link to={`/songs/${songId}/record`} aria-label="Back to the takes">
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <h1 className="mr-auto type-title">Edit {take.name}</h1>
        <p className="type-label" aria-live="polite">
          {save.isPending ? step : unsaved ? "Not saved yet" : saved === null ? "No edits yet" : ""}
        </p>
        <Button
          size="dense"
          disabled={!unsaved || segments.length === 0 || save.isPending}
          title={segments.length === 0 ? "There is nothing left to hear" : undefined}
          onClick={onSave}
        >
          {save.isPending ? "Saving…" : "Save as new take"}
        </Button>
      </header>
      {save.isError && (
        <p role="alert" className="shrink-0 px-4 pb-2 type-label text-danger">
          {messageForError(toApiError(save.error))} Your edit is still here: press Save to try
          again.
        </p>
      )}
      <EditorToolbar
        actions={actions}
        playing={playing}
        looping={loop !== null}
        muted={selected?.muted === true}
        snap={snap}
        snapAvailable={clock !== null}
        onSnap={setSnap}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onFit={fit}
        offBeatCount={fixable.length}
        onFixTiming={() => {
          apply(fixTiming(edit, fixable));
          setSelectedId(null);
        }}
        readout={<PositionReadout player={player} clock={clock} />}
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex w-32 shrink-0 flex-col border-r border-line bg-surface">
          <div className="flex h-6 shrink-0 items-center border-b border-line px-3 type-data text-[11px] text-ink-faint">
            {clock === null ? "Time" : "Bar"}
          </div>
          <div className="flex h-[28%] min-h-16 shrink-0 flex-col justify-center border-b border-line">
            {beat === null ? (
              <span className="px-3 type-label">No beat</span>
            ) : (
              <LaneLevel label="Beat" player={player} lane="beat" initial={0.8} />
            )}
          </div>
          <div className="flex min-h-24 flex-1 flex-col justify-center">
            <LaneLevel label="Vocal" player={player} lane="vocal" initial={1} />
          </div>
        </div>
        <EditorTimeline
          edit={shown}
          selectedId={selectedId}
          player={player}
          vocal={vocal}
          beat={beat}
          clock={clock}
          snap={snap}
          controlsRef={controls}
          onSelect={setSelectedId}
          onCommit={apply}
          onPreview={setPreview}
          onTogglePlay={togglePlay}
        />
      </div>
      <div className="flex min-h-12 shrink-0 items-center border-t border-line px-4 py-2">
        <RegionPanel
          edit={shown}
          region={findRegion(shown, selectedId)}
          clock={clock}
          onGainPreview={(db) => {
            if (selectedId !== null) setPreview(setRegionGain(edit, selectedId, db));
          }}
          onGain={(db) => {
            setPreview(null);
            if (selectedId !== null) apply(setRegionGain(edit, selectedId, db));
          }}
        />
      </div>
      {saved !== null && !unsaved && (
        <SavedNotice songId={songId} takeId={saved.id} name={saved.name} />
      )}
      <LeaveGuard unsaved={unsaved} />
    </section>
  );
}
