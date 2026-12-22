import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AxiosError,
  AxiosHeaders,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import { useMemo, useRef, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WRITE_LYRICS_MIN_BARS, songDetail, takePage, type Draft, type Take } from "@barz/shared";
import { NoMixYet } from "@/features/mix/components/no-mix-yet";
import { MixTabPage } from "@/features/mix/routes/mix-tab-page";
import { StudioRail } from "@/features/studio/components/studio-rail";
import { ERROR_MESSAGES } from "@/shared/api/error-message";
import { http } from "@/shared/api/http";
import { ShortcutsProvider } from "@/shared/shortcuts/shortcuts-provider";
import { songMixQuery } from "@/shared/studio/song-mix";
import { StudioContext, type StudioContextValue } from "@/shared/studio/studio-context";
import {
  StudioSessionContext,
  type StepAction,
  type StudioSessionValue,
} from "@/shared/studio/studio-session";
import { Toaster } from "@/shared/ui/sonner";
import { mixFixture } from "../../test/mix-sample";

const NOW = "2026-12-22T10:00:00.000Z";
const SONG_ID = "65f1c0ffee0123456789ab11";
const TAKE_ID = "65f1c0ffee0123456789ab02";
const ANALYSIS_POLL_WAIT_MS = 5000;

const SONG = songDetail.parse({
  id: SONG_ID,
  title: "Naukri",
  brief: {
    theme: "raat ki shift",
    moods: [],
    tone: null,
    story: null,
    notes: null,
    bpm_min: null,
    bpm_max: null,
    language_mix: { languages: ["roman_urdu"], balance: "balanced" },
  },
  status: "recording",
  status_source: "auto",
  milestones: { has_main_take: true, has_mix: false, has_master: false },
  progress: 50,
  next_step: null,
  beat: { id: "65f1c0ffee0123456789ab03", title: "Beat", bpm: 90, key: null, archived_at: null },
  revision: 1,
  draft_stats: { section_count: 1, bar_count: WRITE_LYRICS_MIN_BARS, word_count: 40 },
  draft_updated_at: NOW,
  archived_at: null,
  activity_at: NOW,
  created_at: NOW,
  updated_at: NOW,
});

const DRAFT: Draft = {
  sections: [
    {
      id: "verse-1",
      type: "verse",
      label: "",
      bars: Array.from({ length: WRITE_LYRICS_MIN_BARS }, (_, index) => ({
        id: `bar-${String(index)}`,
        text: "raat ki shift",
      })),
    },
  ],
};

function takes(analysis: Take["analysis_status"]) {
  return takePage.parse({
    items: [
      {
        id: TAKE_ID,
        song_id: SONG_ID,
        beat_id: SONG.beat?.id ?? null,
        lyric_version_id: null,
        lyric_scope: null,
        source: "uploaded",
        timing_hint: null,
        take_number: 1,
        name: "Take 1",
        notes: "",
        role: "main",
        is_best: false,
        status: "ready",
        failure_code: null,
        analysis_status: analysis,
        files: {
          original_id: TAKE_ID,
          processing_id: null,
          sync_id: null,
          stream_id: null,
          peaks_id: null,
        },
        duration_ms: 8000,
        original: null,
        timing: {
          beat_anchor_ms: 0,
          latency_ms: 0,
          latency_source: "none",
          nudge_ms: 0,
          start_measure: null,
        },
        offset_ms: 0,
        capture: null,
        cleaned_from: null,
        created_at: NOW,
        updated_at: NOW,
        analysis: null,
      },
    ],
    next_cursor: null,
  });
}

// The API at the network edge: what it holds, and the create requests it got.
const api: {
  analysis: Take["analysis_status"];
  mixExists: boolean;
  creates: ((outcome: "created" | "failed") => void)[];
} = { analysis: "ready", mixExists: false, creates: [] };

function answer(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response: AxiosResponse = {
    status,
    statusText: "",
    data,
    headers: new AxiosHeaders(),
    config,
  };
  return status < 400
    ? Promise.resolve(response)
    : Promise.reject(new AxiosError("Refused", "ERR_BAD_RESPONSE", config, null, response));
}

function problem(status: number, code: string) {
  return {
    type: `urn:barz:problem:${code}`,
    title: "Refused",
    status,
    detail: "The mixer didn't answer.",
    code,
    request_id: "3f9a2c1e-0b7d-4e8a-9c6f-1a2b3c4d5e6f",
  };
}

function serve(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const url = config.url ?? "";
  if (url === `/songs/${SONG_ID}/takes`) return answer(config, 200, takes(api.analysis));
  if (url === "/stem-splits") return answer(config, 200, { items: [], next_cursor: null });
  if (url === `/songs/${SONG_ID}/mix` && config.method === "post") {
    return new Promise((resolve, reject) => {
      api.creates.push((outcome) => {
        api.mixExists = outcome === "created";
        const answered =
          outcome === "created"
            ? answer(config, 201, mixFixture({ song_id: SONG_ID }))
            : answer(config, 503, problem(503, "audio_unavailable"));
        answered.then(resolve, reject);
      });
    });
  }
  if (url === `/songs/${SONG_ID}/mix`) {
    return api.mixExists
      ? answer(config, 200, mixFixture({ song_id: SONG_ID }))
      : answer(config, 404, problem(404, "not_found"));
  }
  // The presets never arrive: creating a mix must not wait for them.
  if (url === "/mix/presets") return new Promise(() => undefined);
  throw new Error(`Unexpected request to ${url}`);
}

const unused = vi.fn();
const STUDIO: StudioContextValue = {
  song_id: SONG_ID,
  song: SONG,
  draft: DRAFT,
  deferred_draft: DRAFT,
  revision: 1,
  save_state: "saved",
  flushDraft: () => Promise.resolve({ revision: 1 }),
  selection: null,
  setSelection: unused,
  adoptServerDraft: unused,
  insertIntoBar: unused,
  caret: () => null,
  focusBar: unused,
  openBrief: unused,
  openBeatPicker: unused,
  setBeat: unused,
  saving_beat_id: undefined,
  openPanel: unused,
  page_card_target: null,
  setPageCardTarget: unused,
};

function Session({ children }: { readonly children: ReactNode }) {
  const action = useRef<StepAction | null>(null);
  const session = useMemo<StudioSessionValue>(
    () => ({
      prepare: () => Promise.resolve({ beat_seconds: null }),
      playable: false,
      playTake: () => Promise.resolve(),
      audition_id: null,
      local_take_ids: new Set<string>(),
      keepLocalTake: unused,
      localTake: () => null,
      hushLane: unused,
      lane_hushed: false,
      recording: false,
      setRecording: unused,
      stopRecording: unused,
      setLiveTake: unused,
      subscribeLiveTake: () => unused,
      getLiveTake: () => null,
      open_split: null,
      openSplit: unused,
      meterTap: () => null,
      setLaneTrims: unused,
      live_player: null,
      setLivePlayer: unused,
      setStepAction: (next) => {
        action.current = next;
      },
      runStepAction: (row) => action.current?.(row) ?? false,
    }),
    [],
  );
  return <StudioSessionContext value={session}>{children}</StudioSessionContext>;
}

function MixStep() {
  const mix = useQuery(songMixQuery(SONG_ID));
  if (mix.data === undefined) return <p>Loading</p>;
  return mix.data === null ? (
    <NoMixYet songId={SONG_ID} takesSettling={api.analysis !== "ready"} />
  ) : (
    <p>The console</p>
  );
}

function openMixStep(page: ReactNode = <MixStep />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/songs/${SONG_ID}/mix`]}>
        <ShortcutsProvider>
          <StudioContext value={STUDIO}>
            <Session>
              <StudioRail />
              {page}
              <Toaster theme="light" />
            </Session>
          </StudioContext>
        </ShortcutsProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// The rail's button carries its label twice (desktop and phone), so it is found by its row.
async function nextSaying(label: string, timeout = 1000): Promise<HTMLElement> {
  return waitFor(
    () => {
      const button = document.querySelector<HTMLElement>("[data-next-row]");
      expect(button).toHaveTextContent(label);
      if (button === null) throw new Error("The rail has no Next button.");
      return button;
    },
    { timeout },
  );
}

async function settle(outcome: "created" | "failed") {
  await act(async () => {
    api.creates.at(-1)?.(outcome);
    await Promise.resolve();
  });
}

const adapter = http.defaults.adapter;

beforeEach(() => {
  api.analysis = "ready";
  api.mixExists = false;
  api.creates = [];
  http.defaults.adapter = serve;
});

afterEach(() => {
  if (adapter !== undefined) http.defaults.adapter = adapter;
});

describe("the Next button on Mix before a mix exists", () => {
  it("creates the mix once however often it is pressed, then offers to render it", async () => {
    openMixStep();
    const next = await nextSaying("Create the mix");
    act(() => {
      next.click();
      next.click();
    });
    await userEvent.keyboard("n");

    expect(await nextSaying("Creating the mix")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Creating the mix…" })).toBeDisabled();
    await waitFor(() => {
      expect(api.creates).toHaveLength(1);
    });

    await settle("created");
    expect(await screen.findByText("The console")).toBeInTheDocument();
    expect(await nextSaying("Render the mix")).toHaveAttribute("data-next-row", "5b");
    expect(api.creates).toHaveLength(1);
  });

  it("runs from the Mix page as soon as it offers itself, before the presets load", async () => {
    openMixStep(<MixTabPage />);
    await userEvent.click(await nextSaying("Create the mix"));
    await waitFor(() => {
      expect(api.creates).toHaveLength(1);
    });
    expect(await screen.findByRole("button", { name: "Creating the mix…" })).toBeDisabled();
  });

  it("offers to create it again after a failure", async () => {
    openMixStep();
    await userEvent.click(await nextSaying("Create the mix"));
    await waitFor(() => {
      expect(api.creates).toHaveLength(1);
    });
    await settle("failed");

    expect(await screen.findByText(ERROR_MESSAGES.server)).toBeInTheDocument();
    await userEvent.click(await nextSaying("Create the mix"));
    await waitFor(() => {
      expect(api.creates).toHaveLength(2);
    });
  });

  it("waits while a take is analysed, then offers the mix by itself", async () => {
    api.analysis = "running";
    openMixStep();
    const next = await nextSaying("Analysing your takes");
    expect(next).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("n");
    expect(api.creates).toHaveLength(0);
    // The page still lets the artist mix without the analysis.
    expect(screen.getByRole("button", { name: "Mix this song" })).toBeEnabled();

    api.analysis = "ready";
    expect(await nextSaying("Create the mix", ANALYSIS_POLL_WAIT_MS)).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});
