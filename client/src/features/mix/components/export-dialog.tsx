import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pin, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Mix, Render } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { clientConfig } from "@/shared/config";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { notifyError } from "@/shared/ui/notify";
import { RadioGroup, RadioGroupItem } from "@/shared/ui/radio-group";
import { Label } from "@/shared/ui/label";
import {
  deleteRender,
  downloadUrl,
  mastersQuery,
  mixKeys,
  renderQuery,
  requestRender,
  setKeep,
} from "../api/mix-api";
import { currentMaster } from "../lib/release";
import { renderStageText } from "../lib/render-status";

type Format = "wav24" | "mp3_320";

function MasterRow({
  master,
  onRestore,
}: {
  readonly master: Render;
  readonly onRestore: (render: Render) => void;
}) {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: mixKeys.masters(master.song_id) });
  const keep = useMutation({
    mutationFn: () => setKeep(master.id, !master.keep),
    onSuccess: refresh,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteRender(master.id),
    onSuccess: refresh,
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const achieved = master.master_result?.achieved_lufs ?? null;
  return (
    <li className="grid gap-1 border-t border-line py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="type-label text-ink">
          {new Date(master.created_at).toLocaleString()} · {master.target ?? "master"} ·{" "}
          {master.format === "mp3_320" ? "MP3" : "WAV"}
        </span>
        <span className="type-data text-ink-soft">
          {master.status === "ready"
            ? achieved === null
              ? "–"
              : `${achieved.toFixed(1)} LUFS`
            : renderStageText(master)}
        </span>
      </div>
      {master.settings_changed && (
        <span className="type-data text-ink-faint">Settings changed since this master</span>
      )}
      <div className="flex flex-wrap gap-1">
        <Button
          size="dense"
          variant="ghost"
          aria-pressed={master.keep}
          onClick={() => {
            keep.mutate();
          }}
        >
          <Pin aria-hidden />
          {master.keep ? "Kept" : "Keep"}
        </Button>
        {master.status === "ready" && (
          <Button size="dense" variant="ghost" asChild>
            <a href={downloadUrl(clientConfig.apiBaseUrl, master.id)} download>
              <Download aria-hidden />
              Download
            </a>
          </Button>
        )}
        <Button
          size="dense"
          variant="ghost"
          onClick={() => {
            onRestore(master);
          }}
        >
          <RotateCcw aria-hidden />
          Restore these settings
        </Button>
        <Button
          size="dense"
          variant="ghost"
          aria-label="Delete this master"
          onClick={() => {
            remove.mutate();
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

export function ExportDialog({
  open,
  onOpenChange,
  songId,
  songTitle,
  mix,
  onRestore,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly songId: string;
  readonly songTitle: string;
  readonly mix: Mix;
  readonly onRestore: (render: Render) => void;
}) {
  const queryClient = useQueryClient();
  const [format, setFormat] = useState<Format>("wav24");
  const [exporting, setExporting] = useState<string | null>(null);
  const masters = useQuery({ ...mastersQuery(songId), enabled: open });
  const job = useQuery({ ...renderQuery(exporting ?? ""), enabled: exporting !== null });
  const start = useMutation({
    mutationFn: () =>
      requestRender(songId, {
        kind: "master",
        range: null,
        variant: "processed",
        solo: [],
        format,
      }),
    onSuccess: (render) => {
      setExporting(render.id);
      queryClient.setQueryData(mixKeys.render(render.id), render);
      return queryClient.invalidateQueries({ queryKey: mixKeys.masters(songId) });
    },
    onError: (error) => {
      notifyError(toApiError(error));
    },
  });
  const muted = mix.tracks.filter((track) => track.mute).length;
  const lastMaster = currentMaster(masters.data?.items ?? [], mix.master.target);
  const ready = job.data?.status === "ready" ? job.data : null;
  const name = `${songTitle} (Master).${format === "mp3_320" ? "mp3" : "wav"}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Export</DialogTitle>
          <DialogDescription>
            {mix.master.target} · {mix.master.lufs.toFixed(1)} LUFS · ceiling{" "}
            {mix.master.ceiling_dbtp.toFixed(1)} dBTP · {(mix.master.output_rate / 1000).toFixed(1)}{" "}
            kHz
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          value={format}
          onValueChange={(value) => {
            setFormat(value === "mp3_320" ? "mp3_320" : "wav24");
          }}
          aria-label="Format"
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem id="format-wav" value="wav24" />
            <Label htmlFor="format-wav">WAV 24-bit</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem id="format-mp3" value="mp3_320" />
            <Label htmlFor="format-mp3">MP3 320 kbps</Label>
          </div>
        </RadioGroup>
        <p className="type-data text-ink-soft">File: {name}</p>
        {muted > 0 && (
          <p role="status" className="type-body text-warning">
            {String(muted)} muted track{muted === 1 ? " is" : "s are"} left out of the export.
          </p>
        )}
        {lastMaster?.master_result?.target_reached === false && (
          <p role="status" className="type-body text-warning">
            The last master didn't reach its loudness target cleanly.
          </p>
        )}
        <div aria-live="polite" className="type-body text-ink-soft">
          {job.data !== undefined && job.data.status !== "ready" && renderStageText(job.data)}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={
              start.isPending ||
              (job.data !== undefined &&
                job.data.status !== "ready" &&
                job.data.status !== "failed")
            }
            onClick={() => {
              start.mutate();
            }}
          >
            Render and download
          </Button>
          {ready !== null && (
            <Button variant="secondary" asChild>
              <a href={downloadUrl(clientConfig.apiBaseUrl, ready.id)} download>
                <Download aria-hidden />
                Download {ready.format === "mp3_320" ? "MP3" : "WAV"}
              </a>
            </Button>
          )}
        </div>
        <section aria-label="Master history" className="grid gap-1">
          <h3 className="type-label text-ink">Masters</h3>
          {masters.data?.items.length === 0 && (
            <p className="type-body text-ink-soft">No masters yet.</p>
          )}
          <ul>
            {masters.data?.items.map((master) => (
              <MasterRow key={master.id} master={master} onRestore={onRestore} />
            ))}
          </ul>
        </section>
      </DialogContent>
    </Dialog>
  );
}
