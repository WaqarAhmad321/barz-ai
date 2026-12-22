import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, WandSparkles } from "lucide-react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { useUpdateSong } from "@/features/songs";
import { toApiError } from "@/shared/api/api-error";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { createMixKey, songMixQuery } from "@/shared/studio/song-mix";
import { stepGuide } from "@/shared/studio/step-guide";
import { StepRail } from "@/shared/studio/step-rail";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import {
  STUDIO_MAIN_ID,
  isStepPage,
  STUDIO_STEPS,
  stepAtPath,
  studioPath,
  type StudioStepId,
} from "@/shared/studio/studio-steps";
import { Button } from "@/shared/ui/button";
import { finishedNotice } from "@/shared/lib/song-status";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import {
  beatIsSettling,
  songMastersQuery,
  songSplitProgress,
  songTakesQuery,
  stemSplitsQuery,
} from "../api/studio-api";
import { useStudioBeat } from "../api/use-studio-beat";
import {
  decideNextAction,
  deriveStepStatuses,
  masterProgress,
  mixSetup,
  progressInput,
  type NextAction,
} from "../lib/song-progress";

// Follows the linked beat until its tempo is known, then reads the song and the beat grid again:
// both carry what the analysis found.
function useBeatSettling(): boolean {
  const queryClient = useQueryClient();
  const { link, beat } = useStudioBeat();
  const settling = beat !== null && beatIsSettling(beat);
  const stale = beat !== null && link !== null && !settling && beat.bpm !== link.bpm;
  const beatBpm = beat?.bpm ?? null;
  useEffect(() => {
    if (!stale) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "detail"] });
    void queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.beats, "analysis"] });
  }, [stale, beatBpm, queryClient]);
  return settling;
}

function useSongProgress(current: StudioStepId | null) {
  const studio = useStudio();
  const beatSettling = useBeatSettling();
  const takes = useQuery(songTakesQuery(studio.song_id));
  const splits = useQuery(stemSplitsQuery());
  // A song without a mix has no renders to list (the API answers 404), so nothing is asked.
  const masters = useQuery({
    ...songMastersQuery(studio.song_id),
    enabled: studio.song.milestones.has_mix,
  });
  // Only the Mix step before its first render asks whether the song has a mix to render.
  const mix = useQuery({
    ...songMixQuery(studio.song_id),
    enabled: current === "mix" && !studio.song.milestones.has_mix,
  });
  const creating = useIsMutating({ mutationKey: createMixKey(studio.song_id) }) > 0;
  const split = songSplitProgress(splits.data?.items ?? [], studio.song_id);
  return progressInput(
    studio.song,
    studio.draft,
    takes.data?.items ?? null,
    split,
    mixSetup(mix.data, creating),
    masterProgress(masters.data?.items ?? []),
    beatSettling,
  );
}

function useRunNext(current: StudioStepId | null) {
  const studio = useStudio();
  const navigate = useNavigate();
  const updateSong = useUpdateSong(studio.song_id);
  const session = useStudioSession();
  const goTo = (step: StudioStepId) => {
    const segment = STUDIO_STEPS.find((item) => item.id === step)?.segment ?? "write";
    void navigate(studioPath(studio.song_id, segment));
  };
  return (action: NextAction) => {
    const { target } = action;
    switch (target.kind) {
      case "brief":
        studio.openBrief();
        return;
      case "cowriter":
        studio.openPanel("cowriter");
        return;
      case "step":
        goTo(target.step);
        return;
      case "record_take":
        void navigate(`${studioPath(studio.song_id, "record")}#booth`);
        return;
      case "focus_page":
        if (current === null) {
          goTo("mix");
        } else if (session.runStepAction(action.row)) {
          return;
        }
        document.getElementById(STUDIO_MAIN_ID)?.focus();
        return;
      case "finish":
        updateSong.mutate(
          { status: "finished" },
          {
            onSuccess: (result) => {
              notifySuccess(finishedNotice(result.finished_version_id));
            },
            onError: (error) => {
              notifyError(toApiError(error));
            },
          },
        );
        return;
      case "wait":
        return;
    }
  };
}

// The rail with real step statuses and the one Next button (app-ui.md → Studio v2).
export function StudioRail() {
  const studio = useStudio();
  const { pathname } = useLocation();
  const current = stepAtPath(pathname);
  const input = useSongProgress(current);
  const statuses = deriveStepStatuses(input);
  const next = decideNextAction(input, current);
  const run = useRunNext(current);

  useShortcut({
    keys: "n",
    scope: "Studio",
    description: "Run the next step",
    handler: () => {
      run(next);
    },
  });

  const isStep = next.target.kind === "step";
  const guided = current !== null && isStepPage(pathname) ? current : null;
  return (
    <>
      <StepRail
        songId={studio.song_id}
        current={current}
        statuses={statuses}
        onIdea={() => {
          studio.openBrief();
        }}
        next={
          <Button
            size="default"
            className="h-10 shrink-0 px-3.5 min-[900px]:h-[38px]"
            data-next-row={next.row}
            aria-keyshortcuts="N"
            aria-disabled={next.target.kind === "wait"}
            onClick={() => {
              run(next);
            }}
          >
            {!isStep && <WandSparkles className="size-4" aria-hidden />}
            <span className="hidden min-[1240px]:inline">{next.label}</span>
            <span className="min-[1240px]:hidden">
              <span className="sr-only">{next.label}</span>
              <span aria-hidden>{next.short}</span>
            </span>
            {isStep && <ArrowRight className="size-4" aria-hidden />}
            <kbd
              aria-hidden
              className="hidden h-5 min-w-5 items-center justify-center rounded-xs border border-current/35 px-1 type-data text-[11px] opacity-85 min-[900px]:inline-flex"
            >
              N
            </kbd>
          </Button>
        }
      />
      {guided !== null && (
        <p
          role="note"
          data-testid="step-guide"
          className="shrink-0 border-b border-line bg-page px-4 py-1.5 type-label text-ink-soft min-[900px]:px-5"
        >
          {stepGuide(guided, {
            beat_title: studio.song.beat?.title ?? null,
            has_main_take: input.has_main_take,
            has_mix: input.has_mix,
          })}
        </p>
      )}
    </>
  );
}
