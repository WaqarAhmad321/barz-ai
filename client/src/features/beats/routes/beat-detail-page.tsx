import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import type { BeatPatch } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { ApiError, toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { LoadingBlock } from "@/shared/ui/loading-block";
import { notifyError, notifySuccess } from "@/shared/ui/notify";
import { deleteBeat, patchBeat, rerunAnalysis } from "../api/beats-api";
import { beatAnalysisQuery, beatKeys, beatQuery } from "../api/beats-keys";
import { BeatDetailsForm, BeatTagEditor } from "../components/beat-details-form";
import { BeatTimeline } from "../components/beat-timeline";
import { BpmPanel, KeyPanel } from "../components/tempo-key-panels";

const NOT_FOUND = 404;

function BeatDetail({ beatId }: { beatId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery(beatQuery(beatId));
  const analysis = useQuery(beatAnalysisQuery(beatId));
  const changed = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: beatKeys.detail(beatId) }),
      queryClient.invalidateQueries({ queryKey: beatKeys.analysis(beatId) }),
      queryClient.invalidateQueries({ queryKey: beatKeys.tags() }),
    ]);
  const save = useMutation({
    mutationFn: (patch: BeatPatch) => patchBeat(beatId, patch),
    onSuccess: changed,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const rerun = useMutation({ mutationFn: () => rerunAnalysis(beatId), onSuccess: changed });
  const remove = useMutation({
    mutationFn: () => deleteBeat(beatId),
    onSuccess: async () => {
      notifySuccess("Beat deleted.");
      await queryClient.invalidateQueries({ queryKey: beatKeys.all() });
      await navigate("/beats");
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });

  if (query.isPending) {
    return <LoadingBlock label="Loading the beat" />;
  }
  if (query.isError) {
    const error = toApiError(query.error);
    return error instanceof ApiError && error.status === NOT_FOUND ? (
      <EmptyState
        icon={FileQuestion}
        title="Beat not found"
        description="It may have been deleted."
      />
    ) : (
      <ErrorState
        title="Couldn't load the beat"
        detail={messageForError(error)}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const beat = query.data;
  const result = analysis.data?.analysis ?? null;
  const updating = analysis.data?.status === "queued" || analysis.data?.status === "running";
  const inUse = beat.usage.takes > 0 || beat.usage.mixes > 0;
  const loudness = result?.loudness.integrated_lufs;
  const peak = result?.loudness.true_peak_dbtp;
  return (
    <>
      <PageTitle parts={[beat.title, "Beats"]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-display">{beat.title}</h1>
        <div className="flex flex-wrap gap-2">
          {(beat.analysis_status === "failed" || analysis.data?.outdated === true) && (
            <Button
              variant="secondary"
              disabled={rerun.isPending}
              onClick={() => {
                rerun.mutate();
              }}
            >
              Re-analyse
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              save.mutate({ archived: beat.archived_at === null });
            }}
          >
            {beat.archived_at === null ? "Archive" : "Unarchive"}
          </Button>
          <Button
            variant="destructive"
            disabled={inUse || remove.isPending}
            title={inUse ? "Takes or mixes were made on this beat. Archive it instead." : undefined}
            onClick={() => {
              remove.mutate();
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      {beat.status === "processing" && (
        <p className="type-body text-ink-soft">Processing the upload…</p>
      )}
      {beat.status === "failed" && (
        <p className="type-body text-danger">This beat couldn&apos;t be processed.</p>
      )}
      {beat.status === "ready" && <BeatTimeline beat={beat} analysis={result} />}
      <p className="type-label text-ink-soft">
        Used in {beat.usage.songs} {beat.usage.songs === 1 ? "song" : "songs"}, {beat.usage.takes}{" "}
        {beat.usage.takes === 1 ? "take" : "takes"} and {beat.usage.mixes}{" "}
        {beat.usage.mixes === 1 ? "mix" : "mixes"}.
        {loudness !== null &&
          loudness !== undefined &&
          ` Loudness ${loudness.toFixed(1)} LUFS${peak === null || peak === undefined ? "" : `, peak ${peak.toFixed(1)} dBTP`}.`}
        {beat.original !== null &&
          ` Original ${beat.original.format.toUpperCase()}, ${String(beat.original.sample_rate_hz / 1000)} kHz.`}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <BpmPanel
          key={`${beat.id}:${String(beat.bpm)}`}
          beat={beat}
          analysis={result}
          saving={save.isPending}
          updating={updating}
          onSave={(patch) => {
            save.mutate(patch);
          }}
        />
        <KeyPanel
          beat={beat}
          analysis={result}
          saving={save.isPending}
          onSave={(patch) => {
            save.mutate(patch);
          }}
        />
        <BeatDetailsForm
          key={beat.updated_at}
          beat={beat}
          saving={save.isPending}
          onSave={(patch) => {
            save.mutate(patch);
          }}
        />
        <BeatTagEditor
          beat={beat}
          saving={save.isPending}
          onSave={(patch) => {
            save.mutate(patch);
          }}
        />
      </div>
    </>
  );
}

export function BeatDetailPage() {
  const { beatId = "" } = useParams();
  return (
    <TransportProvider>
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 md:px-8">
        <Link to="/beats" className="flex items-center gap-1 type-ui text-ink-soft hover:text-ink">
          <ArrowLeft aria-hidden className="size-4" />
          All beats
        </Link>
        <BeatDetail key={beatId} beatId={beatId} />
      </main>
    </TransportProvider>
  );
}
