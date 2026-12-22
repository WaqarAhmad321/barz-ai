import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { uploadBeat } from "./beats-api";
import { beatKeys } from "./beats-keys";

const PARALLEL_UPLOADS = 2;
export const BEAT_FILE_TYPES = ".wav,.aif,.aiff,.flac,.mp3,.m4a,.aac,.ogg,.opus,.webm";

export interface UploadItem {
  readonly key: string;
  readonly name: string;
  readonly status: "queued" | "uploading" | "done" | "failed" | "cancelled";
  readonly progress: number;
  readonly error: string | null;
  // For "Already in your library": the beat this file duplicates.
  readonly existing_beat_id: string | null;
}

interface Job {
  readonly item: UploadItem;
  readonly file: File;
  controller: AbortController | null;
}

let uploadCount = 0;

function existingBeatOf(error: unknown): string | null {
  const problem = toApiError(error).problem;
  const id = problem === null ? undefined : problem.existing_beat_id;
  return typeof id === "string" ? id : null;
}

// Files upload two at a time; each keeps its own progress and error.
export function useBeatUploads(onUploaded?: (beatId: string) => void) {
  const queryClient = useQueryClient();
  const jobs = useRef<Job[]>([]);
  const [items, setItems] = useState<readonly UploadItem[]>([]);

  useEffect(
    () => () => {
      for (const job of jobs.current) {
        job.controller?.abort();
      }
    },
    [],
  );

  function publish() {
    setItems(jobs.current.map((job) => job.item));
  }

  function update(key: string, change: Partial<UploadItem>) {
    jobs.current = jobs.current.map((job) =>
      job.item.key === key ? { ...job, item: { ...job.item, ...change } } : job,
    );
    publish();
  }

  function pump() {
    const active = jobs.current.filter((job) => job.item.status === "uploading").length;
    for (const job of jobs.current
      .filter((candidate) => candidate.item.status === "queued")
      .slice(0, PARALLEL_UPLOADS - active)) {
      const controller = new AbortController();
      job.controller = controller;
      update(job.item.key, { status: "uploading" });
      uploadBeat(
        job.file,
        (fraction) => {
          update(job.item.key, { progress: fraction });
        },
        controller.signal,
      ).then(
        (uploaded) => {
          update(job.item.key, { status: "done", progress: 1 });
          onUploaded?.(uploaded.id);
          void queryClient.invalidateQueries({ queryKey: beatKeys.all() });
          pump();
        },
        (error: unknown) => {
          const apiError = toApiError(error);
          update(job.item.key, {
            status: apiError.kind === "cancelled" ? "cancelled" : "failed",
            error:
              apiError.code === "duplicate_beat"
                ? "Already in your library."
                : messageForError(apiError),
            existing_beat_id: existingBeatOf(error),
          });
          pump();
        },
      );
    }
  }

  return {
    items,
    add(files: Iterable<File>) {
      for (const file of files) {
        uploadCount += 1;
        jobs.current = [
          ...jobs.current,
          {
            file,
            controller: null,
            item: {
              key: `upload-${String(uploadCount)}`,
              name: file.name,
              status: "queued",
              progress: 0,
              error: null,
              existing_beat_id: null,
            },
          },
        ];
      }
      publish();
      pump();
    },
    cancel(key: string) {
      const job = jobs.current.find((candidate) => candidate.item.key === key);
      if (job?.item.status === "queued") {
        update(key, { status: "cancelled" });
      }
      job?.controller?.abort();
    },
    clearFinished() {
      jobs.current = jobs.current.filter(
        (job) => job.item.status === "queued" || job.item.status === "uploading",
      );
      publish();
    },
  };
}
