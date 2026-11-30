import { useQuery } from "@tanstack/react-query";
import { Circle, Square } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { TakeMetadata, TakeRole } from "@barz/shared";
import { PageTitle } from "@/shared/a11y/page-title";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { decodeFile } from "@/shared/audio/decode";
import { formatClock } from "@/shared/audio/musical-time";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { useStudio } from "@/shared/studio/studio-context";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { Button } from "@/shared/ui/button";
import { fieldClass } from "@/shared/ui/field-styles";
import { z } from "zod";
import { contextLatency, Microphone, type CapturedTake, type RecordingPlan } from "../api/recorder";
import { songBeatAnalysisQuery, songBeatQuery } from "../api/recordings-api";
import { useSaveTake } from "../api/use-save-take";
import { useTakePlayback } from "@/shared/audio/use-take-playback";
import { CalibrationDialog } from "../components/calibration-dialog";
import { InputMeter } from "../components/input-meter";
import { RecoveryBanner } from "../components/recovery-banner";
import { loadCalibration, saveCalibration } from "../lib/calibration-store";
import { browserFamily, estimateLatencyMs, inputKind, isWirelessLabel } from "../lib/capture-math";
import { appendChunk, saveTakeMeta, storageAvailable } from "../lib/take-store";

const MAX_SECONDS = 600;
const WARN_SECONDS = 570;
const FLUSH_SECONDS = 1;
const TIMER_MS = 250;
const DEVICE_KEY = "barz:record-device";
const HEADPHONES_KEY = "barz:headphones-ok";
const flag = z.enum(["1"]);
const deviceId = z.string().min(1);

type Phase = "setup" | "recording" | "review";

interface Review {
  readonly take: CapturedTake;
  readonly buffer: AudioBuffer;
  readonly metadata: TakeMetadata;
  readonly key: string;
}

function useBeat(beatId: string | null) {
  const beat = useQuery({ ...songBeatQuery(beatId ?? ""), enabled: beatId !== null });
  const analysis = useQuery({ ...songBeatAnalysisQuery(beatId ?? ""), enabled: beatId !== null });
  const syncId = beat.data?.files.sync_id ?? null;
  const audio = useQuery({
    queryKey: ["takes", "beat-audio", syncId ?? ""],
    queryFn: ({ signal }) => decodeFile(syncId ?? "", signal),
    enabled: syncId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
  });
  return {
    beat: beat.data ?? null,
    grid: analysis.data?.analysis?.grid ?? null,
    buffer: audio.data ?? null,
    loading: audio.isPending && syncId !== null,
  };
}

function ReviewPlayer({ beat, review }: { beat: AudioBuffer | null; review: Review }) {
  const transport = useTransport();
  const { status } = useTransportState();
  const offset =
    review.metadata.source === "recorded"
      ? review.metadata.timing.beat_anchor_ms - review.metadata.timing.latency_ms
      : 0;
  const [takes] = useState(() => [
    { id: "review", buffer: review.buffer, offsetMs: offset, gain: 1, muted: false },
  ]);
  useTakePlayback(beat, 0.8, takes);
  return (
    <Button
      variant="secondary"
      onClick={() => {
        if (status === "playing") {
          transport.pause();
        } else {
          void transport.play();
        }
      }}
    >
      {status === "playing" ? "Pause" : "Play over the beat"}
    </Button>
  );
}

function Recorder() {
  const studio = useStudio();
  const navigate = useNavigate();
  const songId = studio.song_id;
  const beatId = studio.song.beat?.id ?? null;
  const { beat, grid, buffer, loading } = useBeat(beatId);
  const save = useSaveTake(songId);
  const [mic, setMic] = useState<Microphone | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState<string | null>(() =>
    readStored("local", DEVICE_KEY, deviceId),
  );
  const [phase, setPhase] = useState<Phase>("setup");
  const [startMeasure, setStartMeasure] = useState(1);
  const [countIn, setCountIn] = useState(1);
  const [click, setClick] = useState(true);
  const [role, setRole] = useState<TakeRole>("main");
  const [seconds, setSeconds] = useState(0);
  const [review, setReview] = useState<Review | null>(null);
  const [progress, setProgress] = useState(0);
  const [calibrating, setCalibrating] = useState(false);
  // Calibration lives in localStorage; saving one bumps this so the screen reads it again.
  const [, bumpCalibration] = useState(0);
  const [headphonesOk, setHeadphonesOk] = useState(
    () => readStored("local", HEADPHONES_KEY, flag) === "1",
  );
  const [crashSafe, setCrashSafe] = useState(true);
  const session = useRef<{
    plan: RecordingPlan;
    beatStartFrame: number;
    key: string;
    startedAt: number;
  } | null>(null);

  useEffect(
    () => () => {
      mic?.close();
    },
    [mic],
  );

  const calibrationKey =
    mic === null
      ? null
      : {
          inputId: device ?? "default",
          outputId: "default",
          sampleRate: mic.context.sampleRate,
          browser: browserFamily(navigator.userAgent),
        };
  const saved = calibrationKey === null ? null : loadCalibration(calibrationKey);
  const latency = contextLatency();
  const latencyMs = saved?.latency_ms ?? estimateLatencyMs(latency.base, latency.output);

  async function openMic(id: string | null) {
    setMicError(null);
    try {
      mic?.close();
      const opened = await Microphone.open(id);
      setMic(opened);
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((entry) => entry.kind === "audioinput"));
      setCrashSafe(await storageAvailable());
    } catch (error) {
      setMic(null);
      setMicError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone access is blocked. Allow it from the address bar's site settings, then press Try again."
          : error instanceof DOMException && error.name === "NotFoundError"
            ? "No microphone found."
            : "The microphone couldn't start. Check it is connected, then try again.",
      );
    }
  }

  function startRecording() {
    if (mic === null) {
      return;
    }
    const startMs = grid === null ? 0 : (grid.downbeats_ms[startMeasure - 1] ?? 0);
    const plan: RecordingPlan = {
      beat: buffer,
      grid,
      startMs,
      countInMeasures: grid === null ? 0 : countIn,
      click: grid !== null && click,
      clickGain: 0.6,
      beatGain: 0.9,
    };
    const key = crypto.randomUUID();
    let pending: Float32Array[] = [];
    let index = 0;
    let lastFlush = 0;
    const { beatStartFrame } = mic.record(plan, (chunk) => {
      pending.push(chunk);
      const now = mic.context.currentTime;
      if (crashSafe && now - lastFlush >= FLUSH_SECONDS) {
        lastFlush = now;
        const merged = new Float32Array(pending.reduce((sum, part) => sum + part.length, 0));
        let at = 0;
        for (const part of pending) {
          merged.set(part, at);
          at += part.length;
        }
        pending = [];
        appendChunk(key, index, merged).catch(() => {
          setCrashSafe(false);
        });
        index += 1;
      }
    });
    session.current = { plan, beatStartFrame, key, startedAt: mic.context.currentTime };
    setSeconds(0);
    setPhase("recording");
    // Keeps the screen on while recording, where the browser supports it.
    if ("wakeLock" in navigator) {
      void navigator.wakeLock.request("screen").catch(() => undefined);
    }
  }

  function stopRecording() {
    const current = session.current;
    if (mic === null || current === null) {
      return;
    }
    const take = mic.finish(current.plan, current.beatStartFrame);
    const reviewBuffer = mic.context.createBuffer(
      1,
      Math.max(1, take.samples.length),
      take.sampleRate,
    );
    reviewBuffer.getChannelData(0).set(take.samples);
    const metadata: TakeMetadata = {
      source: "recorded",
      beat_id: beatId,
      role,
      draft_revision: studio.revision,
      lyric_scope: null,
      timing: {
        beat_anchor_ms: Math.round(take.beatAnchorMs),
        latency_ms: Math.min(1000, Math.max(0, latencyMs)),
        latency_source: saved === null ? "estimated" : "calibrated",
        start_measure: beatId === null ? null : startMeasure,
      },
      capture: {
        browser_family: browserFamily(navigator.userAgent),
        context_sample_rate_hz: take.sampleRate,
        input_kind: inputKind(mic.label),
        applied: mic.settings,
        count_in_measures: current.plan.countInMeasures,
        click: current.plan.click,
      },
    };
    if (crashSafe) {
      saveTakeMeta({
        key: current.key,
        song_id: songId,
        sample_rate: take.sampleRate,
        metadata,
        saved_at: Date.now(),
      }).catch(() => {
        setCrashSafe(false);
      });
    }
    setReview({ take, buffer: reviewBuffer, metadata, key: current.key });
    setPhase("review");
  }

  const tick = useEffectEvent(() => {
    if (mic === null) {
      return;
    }
    const elapsed = mic.context.currentTime - (session.current?.startedAt ?? 0);
    setSeconds(elapsed);
    if (elapsed >= MAX_SECONDS) {
      stopRecording();
    }
  });

  // The timer only shows time; capture and its 10-minute stop run on the audio clock.
  useEffect(() => {
    if (phase !== "recording") {
      return;
    }
    const timer = window.setInterval(tick, TIMER_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [phase]);

  function keep(again: boolean) {
    if (review === null) {
      return;
    }
    save.mutate(
      {
        samples: review.take.samples,
        sampleRate: review.take.sampleRate,
        metadata: review.metadata,
        key: review.key,
        onProgress: setProgress,
      },
      {
        onSuccess: () => {
          setReview(null);
          setPhase("setup");
          if (again) {
            startRecording();
          } else {
            void navigate(`/songs/${songId}/record`);
          }
        },
      },
    );
  }

  const wireless = mic !== null && isWirelessLabel(mic.label);
  const processingLeftOn =
    mic !== null &&
    (mic.settings.echo_cancellation ||
      mic.settings.noise_suppression ||
      mic.settings.auto_gain_control);
  return (
    <main className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6">
      <PageTitle parts={["Record", studio.song.title]} />
      <div className="flex items-center justify-between gap-2">
        <h1 className="type-display">Record a take</h1>
        <Link to={`/songs/${songId}/record`} className="type-ui text-ink-soft hover:text-ink">
          Back to takes
        </Link>
      </div>
      <RecoveryBanner songId={songId} />
      {!headphonesOk && (
        <div
          role="note"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-raised p-3 type-body"
        >
          <span>
            Use wired headphones: speakers leak the beat into your take, and Bluetooth adds 100 ms
            or more of delay.
          </span>
          <Button
            variant="ghost"
            size="dense"
            onClick={() => {
              writeStored("local", HEADPHONES_KEY, "1");
              setHeadphonesOk(true);
            }}
          >
            Don&apos;t show again
          </Button>
        </div>
      )}
      <section
        aria-label="Before you record"
        className="grid gap-3 rounded-md border border-line bg-surface p-4"
      >
        <p className="type-body text-ink">
          {beatId === null
            ? "No beat on this song: you'll record a cappella (no count-in, click or timing analysis)."
            : beat === null || loading
              ? "Loading the beat…"
              : `Recording over “${beat.title}”${grid === null ? " (its grid isn't ready, so no count-in or click)" : ""}.`}
        </p>
        {mic === null ? (
          <div className="grid gap-2">
            <Button className="justify-self-start" onClick={() => void openMic(device)}>
              {micError === null ? "Use my microphone" : "Try again"}
            </Button>
            {micError !== null && (
              <p role="alert" className="type-body text-danger">
                {micError}
              </p>
            )}
          </div>
        ) : (
          <>
            <label className="grid gap-1">
              <span className="type-label text-ink-soft">Input</span>
              <select
                className={fieldClass}
                value={device ?? ""}
                disabled={phase !== "setup"}
                onChange={(event) => {
                  const next = event.target.value === "" ? null : event.target.value;
                  setDevice(next);
                  if (next !== null) writeStored("local", DEVICE_KEY, next);
                  void openMic(next);
                }}
              >
                <option value="">Default microphone</option>
                {devices.map((entry) => (
                  <option key={entry.deviceId} value={entry.deviceId}>
                    {entry.label === "" ? "Microphone" : entry.label}
                  </option>
                ))}
              </select>
            </label>
            <InputMeter mic={mic} />
            <p className="type-label text-ink">
              {saved === null
                ? `Estimated latency ${String(latencyMs)} ms. Calibrate for accurate timing.`
                : `Calibrated: ${String(latencyMs)} ms${saved.stale ? " (over a month old; calibrate again)" : ""}.`}{" "}
              <Button
                variant="link"
                size="dense"
                onClick={() => {
                  setCalibrating(true);
                }}
              >
                Calibrate
              </Button>
            </p>
            {wireless && (
              <p className="type-label text-warning">
                This looks like a Bluetooth device: expect extra delay and phone-quality sound.
              </p>
            )}
            {processingLeftOn && (
              <p className="type-label text-warning">
                Your browser kept voice processing on; levels may pump and the sound may be thinner.
              </p>
            )}
            {!crashSafe && (
              <p className="type-label text-warning">
                Private browsing: a crash would lose this take before it is saved.
              </p>
            )}
          </>
        )}
      </section>
      <section
        aria-label="Settings"
        className="grid gap-3 rounded-md border border-line bg-surface p-4 sm:grid-cols-4"
      >
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Start at measure</span>
          <select
            className={fieldClass}
            value={startMeasure}
            disabled={grid === null || phase !== "setup"}
            onChange={(event) => {
              setStartMeasure(Number(event.target.value));
            }}
          >
            {Array.from({ length: Math.max(1, grid?.downbeats_ms.length ?? 1) }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                {index + 1}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Count-in</span>
          <select
            className={fieldClass}
            value={countIn}
            disabled={grid === null || phase !== "setup"}
            onChange={(event) => {
              setCountIn(Number(event.target.value));
            }}
          >
            {[0, 1, 2].map((measures) => (
              <option key={measures} value={measures}>
                {measures === 0
                  ? "None"
                  : `${String(measures)} measure${measures === 1 ? "" : "s"}`}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">Role</span>
          <select
            className={fieldClass}
            value={role}
            disabled={phase !== "setup"}
            onChange={(event) => {
              setRole(
                event.target.value === "double"
                  ? "double"
                  : event.target.value === "adlib"
                    ? "adlib"
                    : "main",
              );
            }}
          >
            <option value="main">Main</option>
            <option value="double">Double</option>
            <option value="adlib">Ad-lib</option>
          </select>
        </label>
        <label className="flex items-center gap-2 self-end type-body text-ink">
          <input
            type="checkbox"
            className="size-4 accent-ink"
            checked={click}
            disabled={grid === null || phase !== "setup"}
            onChange={(event) => {
              setClick(event.target.checked);
            }}
          />
          Click
        </label>
      </section>
      {phase === "recording" && (
        <section
          aria-label="Recording"
          className="grid gap-2 rounded-md border border-danger bg-surface p-4"
        >
          <p className="type-display" aria-live="off">
            {formatClock(seconds)}
          </p>
          {seconds >= WARN_SECONDS && (
            <p className="type-label text-warning">30 seconds left: takes stop at 10 minutes.</p>
          )}
          <ol className="max-h-48 overflow-y-auto type-body text-ink-soft">
            {studio.draft.sections
              .flatMap((section) => section.bars)
              .filter((bar) => bar.text.trim() !== "")
              .map((bar) => (
                <li key={bar.id}>{bar.text}</li>
              ))}
          </ol>
        </section>
      )}
      {phase === "review" && review !== null && (
        <section
          aria-label="Review"
          className="grid gap-3 rounded-md border border-line bg-surface p-4"
        >
          <p className="type-body text-ink">
            Recorded {formatClock(review.take.samples.length / review.take.sampleRate)}.
          </p>
          <div className="flex flex-wrap gap-2">
            <ReviewPlayer beat={buffer} review={review} />
            <Button
              disabled={save.isPending}
              onClick={() => {
                keep(false);
              }}
            >
              Keep
            </Button>
            <Button
              variant="secondary"
              disabled={save.isPending}
              onClick={() => {
                keep(true);
              }}
            >
              Keep and record again
            </Button>
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => {
                setReview(null);
                setPhase("setup");
              }}
            >
              Discard
            </Button>
          </div>
          {save.isPending && <progress max={1} value={progress} aria-label="Uploading the take" />}
          {save.error !== null && (
            <p role="alert" className="type-body text-danger">
              {messageForError(toApiError(save.error))} The take is kept on this device; press Keep
              to retry.
            </p>
          )}
        </section>
      )}
      <div className="flex gap-2">
        {phase === "recording" ? (
          <Button variant="destructive" onClick={stopRecording}>
            <Square aria-hidden />
            Stop
          </Button>
        ) : (
          <Button
            disabled={mic === null || phase !== "setup" || (beatId !== null && buffer === null)}
            onClick={startRecording}
          >
            <Circle aria-hidden />
            Record
          </Button>
        )}
      </div>
      <CalibrationDialog
        mic={mic}
        open={calibrating}
        onOpenChange={setCalibrating}
        onSave={(value) => {
          if (calibrationKey !== null) {
            saveCalibration(calibrationKey, value);
            bumpCalibration((count) => count + 1);
          }
        }}
      />
    </main>
  );
}

export function RecordTakePage() {
  return (
    <TransportProvider>
      <Recorder />
    </TransportProvider>
  );
}
