import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { keyName, type Mix, type MixPresets, type Render } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { formatDuration } from "@/shared/audio/musical-time";
import { finishedNotice } from "@/shared/lib/song-status";
import { useSession } from "@/shared/session/session-query";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession } from "@/shared/studio/studio-session";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import {
  markSongFinished,
  mastersQuery,
  mixKeys,
  mixQuery,
  patchMix,
  presetsQuery,
  recentMixesQuery,
  requestRender,
  restoreMaster,
} from "../api/mix-api";
import { useComparePlayer } from "../api/use-compare-player";
import { ExportDialog } from "../components/export-dialog";
import {
  ExportPanel,
  FinishPanel,
  ListenPanel,
  MASTER_PANEL_ID,
  MasterPanel,
  SummaryCard,
} from "../components/release-panels";
import {
  RELEASE_HEADING,
  exportReady,
  latestFullMix,
  latestMaster,
  masterInFlight,
  releaseContextLine,
  runsMaster,
  summaryText,
  type ExportFormat,
} from "../lib/release";

const MS_PER_SECOND = 1000;

function Header({ context }: { readonly context: string }) {
  return (
    <header className="flex flex-col gap-2">
      <p className="type-data text-ink-faint">{context}</p>
      <h1 id="release-heading" lang="ur-Latn" className="type-display text-ink">
        {RELEASE_HEADING}
      </h1>
    </header>
  );
}

function Release({
  mix,
  presets,
  masters,
  mixes,
}: {
  readonly mix: Mix;
  readonly presets: MixPresets;
  readonly masters: readonly Render[];
  readonly mixes: readonly Render[];
}) {
  const studio = useStudio();
  const session = useStudioSession();
  const account = useSession();
  const queryClient = useQueryClient();
  const songId = studio.song_id;
  const title = studio.song.title;
  const finished = studio.song.status === "finished";
  const artist = account?.profile.artist_name ?? null;
  const [historyOpen, setHistoryOpen] = useState(false);
  const fullMix = latestFullMix(mixes);
  const master = latestMaster(masters);
  const wavInFlight = masterInFlight(masters, "wav24");
  const player = useComparePlayer(fullMix ?? master, master);

  const refreshMasters = () => queryClient.invalidateQueries({ queryKey: mixKeys.masters(songId) });

  const target = useMutation({
    mutationFn: (next: Mix["master"]["target"]) =>
      patchMix(songId, mix.revision, { master: { target: next } }),
    onSuccess: (next) => {
      queryClient.setQueryData(mixKeys.mix(songId), next);
      return refreshMasters();
    },
    onError: (error) => {
      notifyError(toApiError(error));
      return queryClient.invalidateQueries({ queryKey: mixKeys.mix(songId) });
    },
  });

  const render = useMutation({
    mutationFn: (format: ExportFormat) =>
      requestRender(songId, {
        kind: "master",
        range: null,
        variant: "processed",
        solo: [],
        format,
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(mixKeys.render(result.id), result);
      // A cache hit answers with the finished render at once.
      if (result.status === "ready") notifySuccess("Already rendered with these settings.");
      return refreshMasters();
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  const finish = useMutation({
    mutationFn: () => markSongFinished(songId),
    onSuccess: (song) => {
      queryClient.setQueryData([...queryKeyRoots.songs, "detail", songId], song);
      notifySuccess(finishedNotice(song.finished_version_id));
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "history", songId] }),
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "versions", songId] }),
        queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "list"] }),
        queryClient.invalidateQueries({ queryKey: queryKeyRoots.dashboard }),
      ]);
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  const restore = useMutation({
    mutationFn: (renderId: string) => restoreMaster(songId, mix.revision, renderId),
    onSuccess: (next) => {
      queryClient.setQueryData(mixKeys.mix(songId), next);
      return refreshMasters();
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  // Master the song, unless a master is already on its way: then show where it is.
  function masterSong(): void {
    if (render.isPending) return;
    if (wavInFlight !== null && wavInFlight.status !== "failed") {
      document.getElementById(MASTER_PANEL_ID)?.focus();
      return;
    }
    render.mutate("wav24");
  }

  // The Next button's "Master the song" (row 6b) runs the same master as the page's button.
  const masterNow = useRef(masterSong);
  useEffect(() => {
    masterNow.current = masterSong;
  });
  const { setStepAction } = session;
  useEffect(() => {
    setStepAction((row) => {
      if (!runsMaster(row)) return false;
      masterNow.current();
      return true;
    });
    return () => {
      setStepAction(null);
    };
  }, [setStepAction]);

  // A finished master moves the song's milestones (the rail and the dashboard) and brings the
  // mix it was made from into the compare.
  const masterId = master?.id ?? null;
  useEffect(() => {
    if (masterId === null) return;
    void queryClient.invalidateQueries({ queryKey: [...queryKeyRoots.songs, "detail", songId] });
    void queryClient.invalidateQueries({ queryKey: mixKeys.recentMixes(songId) });
  }, [masterId, queryClient, songId]);

  useShortcut({
    keys: "space",
    scope: "Release",
    description: "Play or pause the master",
    enabled: player.ready,
    handler: () => {
      if (player.playing) player.pause();
      else void player.play();
    },
  });

  const beat = studio.song.beat;
  const lengthMs = master?.duration_ms ?? fullMix?.duration_ms ?? null;
  const facts = {
    title,
    artist,
    bpm: beat?.bpm ?? null,
    key: beat?.key ? keyName(beat.key) : null,
    length: lengthMs === null ? null : formatDuration(lengthMs / MS_PER_SECOND),
    lufs: master?.master_result?.achieved_lufs ?? null,
  };

  return (
    <>
      <Header context={releaseContextLine({ lastMix: fullMix, master, finished })} />
      <ListenPanel master={master} mix={fullMix} player={player} />
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <MasterPanel
          mix={mix}
          presets={presets}
          master={master}
          inFlight={wavInFlight}
          mixLufs={fullMix?.measurements?.integrated_lufs ?? null}
          saving={target.isPending}
          onTarget={(next) => {
            target.mutate(next);
          }}
          onMaster={masterSong}
        />
        <div className="flex flex-col gap-5">
          <SummaryCard
            facts={facts}
            onCopy={() => {
              navigator.clipboard.writeText(summaryText(facts)).then(
                () => {
                  notifySuccess("Copied the summary");
                },
                () => {
                  notifyError("Couldn't copy. Select the card's text and copy it yourself.");
                },
              );
            }}
          />
          <FinishPanel
            songId={songId}
            finished={finished}
            saving={finish.isPending}
            onFinish={() => {
              finish.mutate();
            }}
          />
        </div>
      </div>
      <ExportPanel
        title={title}
        artist={artist}
        hasMaster={master !== null}
        ready={(format) => exportReady(masters, format)}
        inFlight={(format) => masterInFlight(masters, format)}
        onRender={(format) => {
          render.mutate(format);
        }}
        onHistory={() => {
          setHistoryOpen(true);
        }}
      />
      <ExportDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        songId={songId}
        songTitle={title}
        mix={mix}
        onRestore={(chosen) => {
          restore.mutate(chosen.id);
          setHistoryOpen(false);
        }}
      />
    </>
  );
}

function ReleaseScreen() {
  const studio = useStudio();
  const songId = studio.song_id;
  const mix = useQuery(mixQuery(songId));
  // The render lists answer 404 without a mix, so they wait only once the song is known to have
  // none; otherwise they load beside the mix, and the page is ready for the Next button sooner.
  const hasMix = mix.data !== null;
  const presets = useQuery(presetsQuery());
  const masters = useQuery({ ...mastersQuery(songId), enabled: hasMix });
  const mixes = useQuery({ ...recentMixesQuery(songId), enabled: hasMix });

  if (mix.isPending) {
    return <ReleaseLoading />;
  }
  if (mix.isError) {
    return (
      <ReleaseError
        error={mix.error}
        onRetry={() => {
          void mix.refetch();
        }}
      />
    );
  }
  if (mix.data === null) {
    return (
      <>
        <Header
          context={releaseContextLine({
            lastMix: null,
            master: null,
            finished: studio.song.status === "finished",
          })}
        />
        <EmptyState
          icon={SlidersVertical}
          title="Mix the song first"
          description="A master is made from the mix. Set the mix up, then come back to master and export it."
          action={
            <Button asChild>
              <Link to={`/songs/${encodeURIComponent(songId)}/mix`}>Go to Mix</Link>
            </Button>
          }
        />
      </>
    );
  }
  if (presets.isPending || masters.isPending || mixes.isPending) {
    return <ReleaseLoading />;
  }
  if (presets.isError || masters.isError || mixes.isError) {
    return (
      <ReleaseError
        error={presets.error ?? masters.error ?? mixes.error}
        onRetry={() => {
          void presets.refetch();
          void masters.refetch();
          void mixes.refetch();
        }}
      />
    );
  }
  return (
    <Release
      mix={mix.data}
      presets={presets.data}
      masters={masters.data.items}
      mixes={mixes.data.items}
    />
  );
}

function ReleaseLoading() {
  return (
    <>
      <Header context="Release" />
      <LoadingBlock label="Loading the master" />
    </>
  );
}

function ReleaseError({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  return (
    <>
      <Header context="Release" />
      <ErrorState
        title="Couldn't load the master"
        detail={messageForError(toApiError(error))}
        onRetry={onRetry}
      />
    </>
  );
}

// The Release step (app-ui.md → Studio v2 → Release page): listen to the master against the mix,
// master to a loudness target, export, finish and share.
export function ReleasePage() {
  const studio = useStudio();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col px-2 py-4 md:px-8 md:py-8">
      <PageTitle parts={["Release", studio.song.title]} />
      <article
        aria-labelledby="release-heading"
        className="flex flex-col gap-5 rounded-md border border-line bg-surface px-3 py-6 shadow-sm md:px-8 md:py-8"
      >
        <ReleaseScreen />
      </article>
    </div>
  );
}
