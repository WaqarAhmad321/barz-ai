import { useQuery } from "@tanstack/react-query";
import { AudioLines, Disc3, FileQuestion, History, NotebookPen, Sparkles } from "lucide-react";
import {
  Suspense,
  type ComponentType,
  useCallback,
  useDeferredValue,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router";
import { keyName, type AiTool, type Draft, type DraftState, type SongDetail } from "@barz/shared";
import { z } from "zod";
import { ApiError, toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { useSession } from "@/shared/session/session-query";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { readStored, removeStored, writeStored } from "@/shared/storage/device-storage";
import {
  StudioContext,
  type CowriterPanelOptions,
  type FlowPanelOptions,
  type StudioContextValue,
  type StudioSelection,
} from "@/shared/studio/studio-context";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { isNewSongState } from "@/shared/studio/new-song";
import { stepAtPath } from "@/shared/studio/studio-steps";
import { useStudioSlots } from "@/shared/studio/slots";
import { StudioFrame } from "@/shared/studio/studio-frame";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/shared/ui/sheet";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError } from "@/shared/ui/notify";
import { draftQuery, songQuery } from "../api/songs-keys";
import { useUpdateSong } from "../api/use-song-mutations";
import { BriefSheet } from "../components/brief-sheet";
import { SaveIndicator } from "../components/save-indicator";
import { SongMenu } from "../components/song-menu";
import { StatusMenu } from "../components/status-menu";
import { TitleField } from "../components/title-field";
import { VersionDialog } from "../components/version-dialog";
import { editorReducer, initialEditorState } from "../editor/editor-state";
import { deviceCopySchema, sameDraft } from "../lib/autosave";
import { setBarText } from "../lib/editor-ops";
import { mergeDrafts } from "../lib/merge-drafts";
import { SongEditorContext } from "./song-editor-context";
import { deviceCopyKey, useAutosave } from "./use-autosave";

const NOT_FOUND = 404;
const WIDE_QUERY = "(min-width: 1280px)";
const TABLET_QUERY = "(min-width: 768px)";
const PANEL_KEY = "barz:studio-panel";
// "open" is the flow panel, as stored before the co-writer had a panel.
const panelFlag = z.enum(["open", "closed", "cowriter"]);

type PanelState =
  | {
      readonly pane: "cowriter";
      readonly tool_request?: { readonly tool: AiTool; readonly request_key: number };
      readonly suggestion_request?: { readonly id: string; readonly request_key: number };
    }
  | { readonly pane: "flow"; readonly tab: "flow" | "rhymes"; readonly query: string | null };

const FLOW_PANEL: PanelState = { pane: "flow", tab: "flow", query: null };
const COWRITER_PANEL: PanelState = { pane: "cowriter" };

function storedPanel(flag: z.infer<typeof panelFlag> | null): PanelState | null {
  if (flag === "cowriter") return COWRITER_PANEL;
  if (flag === "open") return FLOW_PANEL;
  return null;
}

// Studio v2's chrome (rail, timeline dock, transport bar), drawn inside the studio context by
// the studio feature, so songs never imports it.
export interface StudioChrome {
  readonly Rail: ComponentType;
  readonly Dock: ComponentType;
  readonly Transport: ComponentType;
  // Holds what the chrome and the step pages share inside the studio context (the transport's
  // sources, lane mute and solo, the take being recorded).
  readonly Session: ComponentType<{ children: ReactNode }>;
}

interface StartingDraft {
  draft: Draft;
  recovered: boolean;
}

const storedCopy = z
  .string()
  .transform((text, ctx) => {
    try {
      const value: unknown = JSON.parse(text);
      return value;
    } catch {
      ctx.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(deviceCopySchema);

// FR-SONG-07: a device copy the server never got is merged into what the server has.
function startingDraft(userId: string | null, songId: string, server: DraftState): StartingDraft {
  if (userId === null) {
    return { draft: server.draft, recovered: false };
  }
  const key = deviceCopyKey(userId, songId);
  const copy = readStored("local", key, storedCopy);
  if (copy === null || sameDraft(copy.local_draft, server.draft)) {
    removeStored("local", key);
    return { draft: server.draft, recovered: false };
  }
  const merged = mergeDrafts(copy.base_draft, copy.local_draft, server.draft);
  return { draft: merged.draft, recovered: !sameDraft(merged.draft, server.draft) };
}

function beatMeta(song: SongDetail): string {
  if (song.beat === null) {
    return "No beat yet";
  }
  const { bpm, key, title } = song.beat;
  return [
    bpm === null ? null : `${String(Math.round(bpm))} BPM`,
    key === null ? null : keyName(key),
    title,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

function LoadedStudio({
  song,
  initial,
  chrome,
  children,
}: {
  song: SongDetail;
  initial: DraftState;
  chrome: StudioChrome;
  children: ReactNode;
}) {
  const session = useSession();
  const userId = session?.id ?? null;
  const [start] = useState(() => startingDraft(userId, song.id, initial));
  const [showRecovered, setShowRecovered] = useState(start.recovered);
  const [state, dispatch] = useReducer(editorReducer, start.draft, initialEditorState);
  const deferredDraft = useDeferredValue(state.draft);
  const [selection, setSelection] = useState<StudioSelection | null>(null);
  const [versionOpen, setVersionOpen] = useState(false);
  const [beatOpen, setBeatOpen] = useState(false);
  const saveBeat = useUpdateSong(song.id);
  const { mutate: linkBeat } = saveBeat;
  const savingBeatId = saveBeat.isPending ? saveBeat.variables.beat_id : undefined;
  const setBeat = useCallback(
    (beatId: string | null) => {
      linkBeat(
        { beat_id: beatId },
        {
          onError: (error) => {
            notifyError(toApiError(error));
          },
        },
      );
    },
    [linkBeat],
  );
  const location = useLocation();
  const isNew = isNewSongState(location.state) && initial.draft.sections.length === 0;
  const [briefOpen, setBriefOpen] = useState(isNew);
  const [focusTheme] = useState(isNew);

  const { controller, snapshot } = useAutosave({
    songId: song.id,
    userId,
    initial: {
      draft: initial.draft,
      revision: initial.revision,
      saved_at: initial.draft_updated_at === null ? null : new Date(initial.draft_updated_at),
    },
    startDraft: start.draft,
    draft: state.draft,
    dispatch,
  });

  const flushDraft = useCallback(() => controller.flush(), [controller]);
  const caretRef = useRef<{ bar_id: string; at: number } | null>(null);
  const toolRequestCount = useRef(0);
  const slots = useStudioSlots();
  const wide = useMediaQuery(WIDE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  const [cardTarget, setCardTarget] = useState<HTMLElement | null>(null);
  const [writingPanel, setWritingPanel] = useState<PanelState | null>(() =>
    storedPanel(readStored("local", PANEL_KEY, panelFlag)),
  );
  // Record needs the width for the stage and the takes: a panel left open elsewhere stays closed
  // there until the artist opens it, and is back on the next step.
  const [recordPanel, setRecordPanel] = useState<PanelState | null>(null);
  const onRecord = stepAtPath(location.pathname) === "record";
  const panel = onRecord ? recordPanel : writingPanel;
  const setPanel = useCallback(
    (next: PanelState | null) => {
      if (onRecord) {
        setRecordPanel(next);
        return;
      }
      setWritingPanel(next);
      writeStored(
        "local",
        PANEL_KEY,
        next === null ? "closed" : next.pane === "cowriter" ? "cowriter" : "open",
      );
    },
    [onRecord],
  );
  // Edits the server hasn't confirmed yet; the confirmed draft changes only with a new snapshot.
  const pending =
    snapshot.kind === "saving" || !sameDraft(state.draft, controller.confirmedDraft.draft);

  useShortcut({
    keys: "mod+s",
    scope: "Studio",
    description: "Save now",
    handler: () => {
      controller.flush().catch(() => undefined);
    },
  });
  useShortcut({
    keys: "mod+shift+s",
    scope: "Studio",
    description: "Save a named version",
    handler: () => {
      setVersionOpen(true);
    },
  });
  useShortcut({
    keys: "mod+\\",
    scope: "Studio",
    description: "Show or hide the side panel",
    handler: () => {
      setPanel(panel === null ? FLOW_PANEL : null);
    },
  });
  useShortcut({
    keys: "mod+alt+k",
    scope: "Studio",
    description: "Show or hide the co-writer",
    handler: () => {
      setPanel(panel?.pane === "cowriter" ? null : COWRITER_PANEL);
    },
  });
  useShortcut({
    keys: "mod+alt+f",
    scope: "Studio",
    description: "Open the flow panel",
    handler: () => {
      setPanel(FLOW_PANEL);
    },
  });
  useShortcut({
    keys: "mod+alt+r",
    scope: "Studio",
    description: "Find rhymes for the word at the caret",
    handler: () => {
      setPanel({ pane: "flow", tab: "rhymes", query: null });
    },
  });
  useShortcut({
    keys: "b",
    scope: "Studio",
    description: "Open the brief",
    handler: () => {
      setBriefOpen(true);
    },
  });

  const studio = useMemo<StudioContextValue>(
    () => ({
      song_id: song.id,
      song,
      draft: state.draft,
      deferred_draft: deferredDraft,
      revision: snapshot.revision,
      save_state: snapshot.kind,
      flushDraft,
      selection,
      setSelection,
      adoptServerDraft: (next) => {
        controller.adoptServer(next);
      },
      insertIntoBar: (barId, text, at) => {
        const current = state.draft.sections.flatMap((s) => s.bars).find((bar) => bar.id === barId);
        if (current !== undefined) {
          const updated = `${current.text.slice(0, at)}${text}${current.text.slice(at)}`;
          dispatch({
            type: "apply",
            draft: setBarText(state.draft, barId, updated),
            caret: { bar_id: barId, at: at + text.length },
          });
        }
      },
      focusBar: (barId) => {
        document
          .querySelector<HTMLTextAreaElement>(`[data-bar-id="${CSS.escape(barId)}"]`)
          ?.focus();
      },
      caret: () => caretRef.current,
      openBrief: () => {
        setBriefOpen(true);
      },
      openBeatPicker: () => {
        setBeatOpen(true);
      },
      setBeat,
      saving_beat_id: savingBeatId,
      openPanel: (pane: "cowriter" | "flow", options?: CowriterPanelOptions | FlowPanelOptions) => {
        if (pane === "cowriter") {
          const cowriter: CowriterPanelOptions =
            options !== undefined && ("tool_request" in options || "suggestion_id" in options)
              ? options
              : {};
          const request = cowriter.tool_request;
          if (cowriter.suggestion_id !== undefined) {
            toolRequestCount.current += 1;
            setPanel({
              pane: "cowriter",
              suggestion_request: {
                id: cowriter.suggestion_id,
                request_key: toolRequestCount.current,
              },
            });
            return;
          }
          if (request === undefined) {
            setPanel(COWRITER_PANEL);
            return;
          }
          setSelection(request.target);
          toolRequestCount.current += 1;
          setPanel({
            pane: "cowriter",
            tool_request: { tool: request.tool, request_key: toolRequestCount.current },
          });
          return;
        }
        const flow =
          options !== undefined && ("tab" in options || "query" in options) ? options : {};
        setPanel({ pane: "flow", tab: flow.tab ?? "flow", query: flow.query ?? null });
      },
      // Only beside the margin co-writer: on narrower screens the panel is a sheet over the page.
      page_card_target: wide ? cardTarget : null,
      setPageCardTarget: setCardTarget,
    }),
    [
      cardTarget,
      controller,
      deferredDraft,
      flushDraft,
      setBeat,
      savingBeatId,
      setPanel,
      selection,
      snapshot.kind,
      snapshot.revision,
      song,
      state.draft,
      wide,
    ],
  );

  const editor = useMemo(
    () => ({
      song,
      state,
      dispatch,
      autosave: controller,
      saved_at: snapshot.saved_at,
      openVersionDialog: () => {
        setVersionOpen(true);
      },
      openBrief: () => {
        setBriefOpen(true);
      },
      trackCaret: (caret: { bar_id: string; at: number }) => {
        caretRef.current = caret;
      },
    }),
    [controller, snapshot.saved_at, song, state],
  );

  const FlowPaneSlot = slots.FlowPane;
  const CowriterSlot = slots.CowriterPane;
  const hasPanels = FlowPaneSlot !== undefined || CowriterSlot !== undefined;
  let panelContent: ReactNode = null;
  if (panel?.pane === "cowriter" && CowriterSlot !== undefined) {
    panelContent = (
      <Suspense fallback={<LoadingBlock label="Loading the co-writer" className="p-4" />}>
        <CowriterSlot
          tool_request={panel.tool_request ?? null}
          suggestion_request={panel.suggestion_request ?? null}
        />
      </Suspense>
    );
  } else if (panel?.pane === "flow" && FlowPaneSlot !== undefined) {
    panelContent = (
      <Suspense fallback={<LoadingBlock label="Loading the flow panel" className="p-4" />}>
        <FlowPaneSlot
          tab={panel.tab}
          query={panel.query}
          onTabChange={(tab) => {
            setPanel({ pane: "flow", tab, query: null });
          }}
        />
      </Suspense>
    );
  }

  return (
    <StudioContext value={studio}>
      <SongEditorContext value={editor}>
        <chrome.Session>
          <StudioFrame
            songId={song.id}
            title={<TitleField key={song.title} songId={song.id} title={song.title} />}
            meta={beatMeta(song)}
            status={<StatusMenu song={song} />}
            rail={<chrome.Rail />}
            dock={<chrome.Dock />}
            transport={<chrome.Transport />}
            saveState={
              <>
                <SaveIndicator
                  snapshot={snapshot}
                  pending={pending}
                  onRetry={() => {
                    controller.retryNow();
                  }}
                />
                <Button
                  variant="ghost"
                  size="dense"
                  onClick={() => {
                    setBriefOpen(true);
                  }}
                >
                  <NotebookPen aria-hidden />
                  <span className="sr-only md:not-sr-only">Brief</span>
                </Button>
                <Button
                  variant="ghost"
                  size="dense"
                  onClick={() => {
                    setVersionOpen(true);
                  }}
                >
                  <History aria-hidden />
                  <span className="sr-only md:not-sr-only">Save version</span>
                </Button>
                {slots.BeatPicker !== undefined && (
                  <Button
                    variant="ghost"
                    size="dense"
                    onClick={() => {
                      setBeatOpen(true);
                    }}
                  >
                    <Disc3 aria-hidden />
                    <span className="sr-only md:not-sr-only">Beat</span>
                  </Button>
                )}
                {CowriterSlot !== undefined && (
                  <Button
                    variant={panel?.pane === "cowriter" ? "secondary" : "ghost"}
                    size="dense"
                    aria-pressed={panel?.pane === "cowriter"}
                    onClick={() => {
                      setPanel(panel?.pane === "cowriter" ? null : COWRITER_PANEL);
                    }}
                  >
                    <Sparkles aria-hidden />
                    <span className="sr-only md:not-sr-only">Co-writer</span>
                  </Button>
                )}
                {FlowPaneSlot !== undefined && (
                  <Button
                    variant={panel?.pane === "flow" ? "secondary" : "ghost"}
                    size="dense"
                    aria-pressed={panel?.pane === "flow"}
                    onClick={() => {
                      setPanel(panel?.pane === "flow" ? null : FLOW_PANEL);
                    }}
                  >
                    <AudioLines aria-hidden />
                    <span className="sr-only md:not-sr-only">Flow</span>
                  </Button>
                )}
                <SongMenu song={song} draft={state.draft} flushDraft={flushDraft} />
              </>
            }
            rightPanel={wide && panelContent !== null ? panelContent : undefined}
          >
            {showRecovered && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 border-b border-line bg-raised px-4 py-2 type-label text-ink"
              >
                Recovered unsaved lyrics from your last session.
                <Button
                  variant="ghost"
                  size="dense"
                  onClick={() => {
                    setShowRecovered(false);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            )}
            {snapshot.merged && (
              <div
                role="status"
                className="border-b border-line bg-raised px-4 py-2 type-label text-ink"
              >
                Merged changes from another tab. Bars marked “two versions” hold both texts.
              </div>
            )}
            {children}
            {slots.LyricAnalyzer !== undefined && (
              <Suspense fallback={null}>
                <slots.LyricAnalyzer />
              </Suspense>
            )}
          </StudioFrame>
          {!wide && hasPanels && (
            <Sheet
              open={panelContent !== null}
              onOpenChange={(open) => {
                if (!open) {
                  setPanel(null);
                }
              }}
            >
              <SheetContent
                side={tablet ? "right" : "bottom"}
                className={tablet ? "w-full p-0 sm:max-w-md" : "flex h-[85dvh] flex-col p-0 pt-2"}
              >
                <SheetTitle className="sr-only">
                  {panel?.pane === "cowriter" ? "Co-writer" : "Flow and rhymes"}
                </SheetTitle>
                {panelContent}
              </SheetContent>
            </Sheet>
          )}
          {slots.BeatPicker !== undefined && (
            <Sheet open={beatOpen} onOpenChange={setBeatOpen}>
              <SheetContent side="right" className="w-full p-0 sm:max-w-md" showCloseButton={false}>
                <SheetTitle className="sr-only">Beat</SheetTitle>
                <Suspense fallback={<LoadingBlock label="Loading beats" className="p-4" />}>
                  <slots.BeatPicker
                    value={song.beat?.id ?? null}
                    onChange={setBeat}
                    onClose={() => {
                      setBeatOpen(false);
                    }}
                  />
                </Suspense>
              </SheetContent>
            </Sheet>
          )}
          <BriefSheet
            song={song}
            open={briefOpen}
            focusTheme={focusTheme}
            onOpenChange={setBriefOpen}
          />
          <VersionDialog
            songId={song.id}
            open={versionOpen}
            onOpenChange={setVersionOpen}
            flushDraft={flushDraft}
          />
        </chrome.Session>
      </SongEditorContext>
    </StudioContext>
  );
}

export function SongStudio({
  songId,
  chrome,
  children,
}: {
  songId: string;
  chrome: StudioChrome;
  children: ReactNode;
}) {
  const song = useQuery(songQuery(songId));
  const draft = useQuery(draftQuery(songId));

  const failure = song.error ?? draft.error;
  if (failure !== null) {
    const missing = failure instanceof ApiError && failure.status === NOT_FOUND;
    return (
      <StudioFrame songId={songId}>
        <h1 className="sr-only">{missing ? "Song not found" : "Song unavailable"}</h1>
        {missing ? (
          <EmptyState
            icon={FileQuestion}
            title="This song isn't in your studio"
            description="It may have been deleted, or the link is wrong."
            action={
              <Button asChild variant="secondary">
                <Link to="/">Go to your songs</Link>
              </Button>
            }
          />
        ) : (
          <ErrorState
            title="Couldn't open this song"
            detail={
              failure instanceof ApiError ? messageForError(failure) : "Something went wrong."
            }
            onRetry={() => {
              void song.refetch();
              void draft.refetch();
            }}
          />
        )}
      </StudioFrame>
    );
  }
  if (song.data === undefined || draft.data === undefined) {
    return (
      <StudioFrame songId={songId}>
        <h1 className="sr-only">Opening the song</h1>
        <div className="mx-auto w-full max-w-lyrics px-4 py-8 md:px-8">
          <LoadingBlock label="Opening the song" />
        </div>
      </StudioFrame>
    );
  }
  return (
    <LoadedStudio key={songId} song={song.data} initial={draft.data} chrome={chrome}>
      {children}
    </LoadedStudio>
  );
}
