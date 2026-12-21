import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Render, RenderRequest } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { notifyError } from "@/shared/ui/notify";
import { mixKeys, renderQuery, requestRender } from "./mix-api";

export interface Pair {
  readonly a: string;
  readonly b: string;
}

export interface PreviewRange {
  readonly start_ms: number;
  readonly end_ms: number;
}

function readyIn(cache: (id: string) => Render | undefined, pair: Pair | null): boolean {
  return pair !== null && cache(pair.a)?.status === "ready" && cache(pair.b)?.status === "ready";
}

// Requests before-and-after renders and keeps playing the last ready pair while a new one renders.
export function usePreviews(songId: string) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState<Pair | null>(null);
  const [previous, setPrevious] = useState<Pair | null>(null);
  const [requesting, setRequesting] = useState(false);
  const cached = (id: string) => queryClient.getQueryData<Render>(mixKeys.render(id));
  const a = useQuery({ ...renderQuery(current?.a ?? ""), enabled: current !== null });
  const b = useQuery({ ...renderQuery(current?.b ?? ""), enabled: current !== null });
  const currentReady = a.data?.status === "ready" && b.data?.status === "ready";
  const heard = currentReady ? current : previous;
  const heardA = useQuery({ ...renderQuery(heard?.a ?? ""), enabled: heard !== null });
  const heardB = useQuery({ ...renderQuery(heard?.b ?? ""), enabled: heard !== null });

  async function request(before: RenderRequest, after: RenderRequest): Promise<Pair | null> {
    setRequesting(true);
    try {
      const [first, second] = await Promise.all([
        requestRender(songId, before),
        requestRender(songId, after),
      ]);
      queryClient.setQueryData(mixKeys.render(first.id), first);
      queryClient.setQueryData(mixKeys.render(second.id), second);
      if (readyIn(cached, current)) setPrevious(current);
      const pair = { a: first.id, b: second.id };
      setCurrent(pair);
      return pair;
    } catch (error) {
      notifyError(toApiError(error));
      return null;
    } finally {
      setRequesting(false);
    }
  }

  return {
    requesting,
    pending: [a.data, b.data].filter(
      (render): render is Render => render !== undefined && render.status !== "ready",
    ),
    failed: [a.data, b.data].find((render) => render?.status === "failed") ?? null,
    hearingPrevious: !currentReady && previous !== null && current !== null,
    a: heardA.data ?? null,
    b: heardB.data ?? null,
    request,
    // Shows a pair rendered elsewhere, such as the full mix against its master.
    show(pair: Pair) {
      if (readyIn(cached, current)) setPrevious(current);
      setCurrent(pair);
    },
  };
}
