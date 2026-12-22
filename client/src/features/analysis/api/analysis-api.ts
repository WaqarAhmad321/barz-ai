import { queryOptions } from "@tanstack/react-query";
import {
  beatAnalysisState,
  beatDetail,
  jobAccepted,
  take,
  takeAnalysisState,
  takeComparison,
  feedbackState,
  type FeedbackState,
  type TakeAnalysisState,
} from "@barz/shared";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

const POLL_MS = 2000;

const takePath = (takeId: string) => `/takes/${encodeURIComponent(takeId)}`;
const beatPath = (beatId: string) => `/beats/${encodeURIComponent(beatId)}`;

export const analysisKeys = {
  all: () => queryKeyRoots.analysis,
  take: (takeId: string) => [...queryKeyRoots.analysis, "take", takeId] as const,
  feedback: (takeId: string) => [...queryKeyRoots.analysis, "feedback", takeId] as const,
  comparison: (takeId: string, withId: string) =>
    [...queryKeyRoots.analysis, "comparison", takeId, withId] as const,
};

// The take, its beat and the beat's grid use the recordings and beats keys, so the features
// share one cache entry each.
const takeKey = (takeId: string) => [...queryKeyRoots.takes, "detail", takeId] as const;
const beatKey = (beatId: string) => [...queryKeyRoots.beats, "detail", beatId] as const;
const beatAnalysisKey = (beatId: string) => [...queryKeyRoots.beats, "analysis", beatId] as const;

type RunningStatus = "queued" | "running";

export function isRunningStatus(status: TakeAnalysisState["status"]): status is RunningStatus {
  return status === "queued" || status === "running";
}

export function isRunning(state: Pick<TakeAnalysisState, "status"> | undefined): boolean {
  return state !== undefined && isRunningStatus(state.status);
}

export const takeAnalysisQuery = (takeId: string) =>
  queryOptions({
    queryKey: analysisKeys.take(takeId),
    queryFn: ({ signal }) =>
      request(takeAnalysisState, { method: "GET", url: `${takePath(takeId)}/analysis`, signal }),
    refetchInterval: (query) => (isRunning(query.state.data) ? POLL_MS : false),
  });

export const analysedTakeQuery = (takeId: string) =>
  queryOptions({
    queryKey: takeKey(takeId),
    queryFn: ({ signal }) => request(take, { method: "GET", url: takePath(takeId), signal }),
  });

export const takeBeatQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatKey(beatId),
    queryFn: ({ signal }) => request(beatDetail, { method: "GET", url: beatPath(beatId), signal }),
  });

export const beatGridQuery = (beatId: string) =>
  queryOptions({
    queryKey: beatAnalysisKey(beatId),
    queryFn: ({ signal }) =>
      request(beatAnalysisState, { method: "GET", url: `${beatPath(beatId)}/analysis`, signal }),
  });

export const comparisonQuery = (takeId: string, withId: string) =>
  queryOptions({
    queryKey: analysisKeys.comparison(takeId, withId),
    queryFn: ({ signal }) =>
      request(takeComparison, {
        method: "GET",
        url: `${takePath(takeId)}/analysis/comparison`,
        params: { with: withId },
        signal,
      }),
  });

function writing(state: Pick<FeedbackState, "status"> | undefined): boolean {
  return state?.status === "queued" || state?.status === "running";
}

export const feedbackQuery = (takeId: string) =>
  queryOptions({
    queryKey: analysisKeys.feedback(takeId),
    queryFn: ({ signal }) =>
      request(feedbackState, { method: "GET", url: `${takePath(takeId)}/feedback`, signal }),
    refetchInterval: (query) => (writing(query.state.data) ? POLL_MS : false),
  });

export function requestFeedback(takeId: string) {
  return request(jobAccepted, { method: "POST", url: `${takePath(takeId)}/feedback` });
}

export function reanalyseTake(takeId: string) {
  return request(jobAccepted, {
    method: "POST",
    url: `${takePath(takeId)}/analysis`,
    data: { stages: "all" },
  });
}
