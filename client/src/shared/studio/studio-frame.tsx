import { ArrowLeft, History } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { cn } from "@/shared/lib/utils";
import { AvatarMenu } from "@/shared/shell/avatar-menu";
import { Wordmark } from "@/shared/shell/wordmark";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { ResizablePanel, useStoredSize } from "@/shared/ui/resizable-panel";
import { ConsoleSlotContext, type ConsoleSlot } from "./console-slot";
import { StepRail } from "./step-rail";
import {
  STUDIO_MAIN_ID,
  STUDIO_STEPS,
  stepAtPath,
  studioPath,
  type StudioStep,
} from "./studio-steps";

const PANEL_WIDTH_KEY = "barz:panel-width";
const DEFAULT_PANEL_PX = 360;
const MIN_PANEL_PX = 280;
const MAX_PANEL_SHARE = 0.45;

export interface StudioFrameProps {
  readonly songId: string;
  readonly title?: ReactNode;
  // Beat BPM · key · title, in Data type under or beside the title.
  readonly meta?: ReactNode;
  readonly status?: ReactNode;
  readonly saveState?: ReactNode;
  // The progress rail; without one the steps still navigate, without statuses.
  readonly rail?: ReactNode;
  readonly rightPanel?: ReactNode;
  // The timeline dock, between the page and the transport bar; the page shrinks to make room.
  readonly dock?: ReactNode;
  readonly transport?: ReactNode;
  readonly children: ReactNode;
}

function StepShortcuts({ songId, step }: { songId: string; step: StudioStep }) {
  const navigate = useNavigate();
  const go = () => {
    if (step.segment !== null) {
      void navigate(studioPath(songId, step.segment));
    }
  };
  const enabled = step.key !== null && step.segment !== null;
  useShortcut({
    keys: step.key ?? "",
    scope: "Studio",
    description: `Go to ${step.label}`,
    enabled,
    handler: go,
  });
  useShortcut({
    keys: `mod+${step.key ?? ""}`,
    scope: "Studio",
    description: `Go to ${step.label} (while typing)`,
    enabled,
    handler: go,
  });
  return null;
}

export function StudioFrame({
  songId,
  title,
  meta,
  status,
  saveState,
  rail,
  rightPanel,
  dock,
  transport,
  children,
}: StudioFrameProps) {
  const { pathname } = useLocation();
  const [consoleMount, setConsoleMount] = useState<HTMLElement | null>(null);
  const [consoleShown, setConsoleShown] = useState(false);
  const [panelWidth, setPanelWidth] = useStoredSize(PANEL_WIDTH_KEY, DEFAULT_PANEL_PX);
  const consoleSlot = useMemo<ConsoleSlot>(
    () => ({ mount: consoleMount, shown: consoleShown, setShown: setConsoleShown }),
    [consoleMount, consoleShown],
  );
  return (
    <ConsoleSlotContext value={consoleSlot}>
      <div className="flex min-h-0 flex-1 flex-col bg-page">
        {STUDIO_STEPS.map((step) => (
          <StepShortcuts key={step.id} songId={songId} step={step} />
        ))}
        <header className="flex h-topbar-phone shrink-0 items-center gap-1 bg-page pr-2 pl-1 md:h-topbar md:gap-3 md:px-4">
          <Link
            to="/"
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-sm px-2 type-ui text-ink-soft hover:bg-raised hover:text-ink"
          >
            <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden />
            <span className="sr-only">Songs</span>
          </Link>
          <Link to="/" aria-hidden tabIndex={-1} className="hidden text-ink lg:inline-flex">
            <Wordmark className="h-[18px] w-auto" />
          </Link>
          <div className="flex min-w-[7.5rem] flex-1 items-center gap-3 lg:border-l lg:border-line lg:pl-3">
            {/* The title takes the width it needs; the beat details get what is left. */}
            <div className="flex min-w-0 flex-col md:grid md:grid-cols-[minmax(0,max-content)_minmax(0,1fr)] md:items-baseline md:gap-3">
              {title}
              {meta !== undefined && (
                <span className="truncate type-data text-ink-soft">{meta}</span>
              )}
            </div>
            <div className="hidden shrink-0 md:flex">{status}</div>
          </div>
          {/* On a phone the actions scroll sideways so the title keeps its room. */}
          <div className="relative ml-auto flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] md:shrink-0 md:gap-2 md:overflow-visible [&>*]:shrink-0">
            <div className="flex md:hidden">{status}</div>
            {saveState}
            <NavLink
              to={studioPath(songId, "history")}
              className={({ isActive }) =>
                cn(
                  "flex h-8 min-w-8 items-center justify-center gap-2 rounded-sm px-2 type-ui text-ink-soft hover:bg-raised hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11",
                  isActive && "bg-raised text-ink",
                )
              }
            >
              <History className="size-4" aria-hidden />
              <span className="sr-only md:not-sr-only">History</span>
            </NavLink>
          </div>
          <AvatarMenu />
        </header>

        {rail ?? <StepRail songId={songId} current={stepAtPath(pathname)} statuses={null} />}

        <div className={cn("flex flex-1", consoleShown ? "min-h-20" : "min-h-0")}>
          <div id={STUDIO_MAIN_ID} tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto">
            {children}
          </div>
          {rightPanel !== undefined && (
            <ResizablePanel
              as="aside"
              label="Studio panel"
              resizeLabel="Resize the side panel"
              edge="left"
              size={panelWidth}
              defaultSize={DEFAULT_PANEL_PX}
              min={MIN_PANEL_PX}
              max={() => Math.floor(window.innerWidth * MAX_PANEL_SHARE)}
              onSizeChange={setPanelWidth}
              className="hidden shrink-0 border-l border-dashed border-line bg-page xl:block"
            >
              <div className="h-full overflow-y-auto">{rightPanel}</div>
            </ResizablePanel>
          )}
        </div>

        <div
          ref={setConsoleMount}
          className={cn("flex flex-col", consoleShown ? "min-h-40" : "shrink-0")}
        />
        {dock}
        {transport !== undefined && (
          <div className="shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
            {transport}
          </div>
        )}
      </div>
    </ConsoleSlotContext>
  );
}
