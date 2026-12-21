import { useQuery } from "@tanstack/react-query";
import { Circle, Square } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation } from "react-router";
import { z } from "zod";
import { TAKE_ROLES, type Take, type TakeMetadata, type TakeRole } from "@barz/shared";
import { toApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";
import { formatClock } from "@/shared/audio/musical-time";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { cn } from "@/shared/lib/utils";
import { filledBarCount } from "@/shared/studio/draft-bars";
import { LivePeaks } from "@/shared/studio/live-take";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession, type PreparedSession } from "@/shared/studio/studio-session";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { Button } from "@/shared/ui/button";
import { nativeSelectClass } from "@/shared/ui/field-styles";
import { contextLatency, Microphone, type CapturedTake, type RecordingPlan } from "../api/recorder";
import { songBeatAnalysisQuery, songBeatQuery } from "../api/recordings-api";
import { useSaveTake } from "../api/use-save-take";
import { loadCalibration, saveCalibration } from "../lib/calibration-store";
import { boothHeading, countInBeatsLeft, sectionAtBar } from "../lib/booth";
import { browserFamily, estimateLatencyMs, inputKind, isWirelessLabel } from "../lib/capture-math";
import { appendChunk, saveTakeMeta, storageAvailable } from "../lib/take-store";
import { CalibrationDialog } from "./calibration-dialog";
import { InputMeter } from "./input-meter";
import { RecoveryBanner } from "./recovery-banner";
import { Teleprompter } from "./teleprompter";
import { useBarClock } from "@/shared/studio/bar-clock-context";

const MAX_SECONDS = 600;
const WARN_SECONDS = 570;
const FLUSH_SECONDS = 1;
const TIMER_MS = 100;
const BEATS_PER_MEASURE = 4;
const MS_PER_SECOND = 1000;
const CLICK_GAIN = 0.6;
const REVIEW_SOURCE_ID = "booth-review";
const BOOTH_HASH = "#booth";
const DEVICE_KEY = "barz:record-device";
const HEADPHONES_KEY = "barz:headphones-ok";
const flag = z.enum(["1"]);
const deviceId = z.string().min(1);
const ROLE_LABELS: Record<TakeRole, string> = { main: "Main", double: "Double", adlib: "Ad-lib" };

type Phase = "setup" | "recording" | "review";

interface Review {
  readonly take: CapturedTake;
  readonly metadata: TakeMetadata;
  readonly key: string;
}

interface Session {
  readonly plan: RecordingPlan;
  readonly beatStartFrame: number;
  readonly key: string;
  readonly captureAt: number;
  readonly beatAt: number;
  readonly countInSeconds: number;
  readonly liveStartSeconds: number;
  readonly role: TakeRole;
  readonly peaks: LivePeaks;
}

function contextLine(takes: readonly Take[], startBar: number, section: string | null): string {
  const kept = takes.filter((take) => take.status !== "failed");
  const count =
    kept.length === 0
      ? "No takes yet"
      : `${String(kept.length)} take${kept.length === 1 ? "" : "s"}`;
  const main = kept.some((take) => take.role === "main") ? "main take down" : "no main take";
  const start = `starts at bar ${String(startBar)}${section === null ? "" : ` (${section})`}`;
  return `${count} · ${main} · ${start}`;
}

// app-ui.md → Studio v2 → Record (Booth): the teleprompter, count-in and record control over the
// shell's transport. One clock: the beat plays from the transport, started on the audio-context
// time the capture and the count-in were scheduled against.
export function Booth({ takes }: { takes: readonly Take[] }) {
  const studio = useStudio();
  const session = useStudioSession();
  const { setLiveTake, setRecording } = session;
  const transport = useTransport();
  const { status } = useTransportState();
  const location = useLocation();
  const songId = studio.song_id;
  const beatLink = studio.song.beat;
  const beatId = beatLink?.id ?? null;
  const barClock = useBarClock();
  const beat = useQuery({ ...songBeatQuery(beatId ?? ""), enabled: beatId !== null });
  const analysis = useQuery({ ...songBeatAnalysisQuery(beatId ?? ""), enabled: beatId !== null });
  const grid = analysis.data?.analysis?.grid ?? null;
  const save = useSaveTake(songId);
  const [mic, setMic] = useState<Microphone | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedSession | null>(null);
  const [prepareError, setPrepareError] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState<string | null>(() =>
    readStored("local", DEVICE_KEY, deviceId),
  );
  const [phase, setPhase] = useState<Phase>("setup");
  const [startBar, setStartBar] = useState(1);
  const [countIn, setCountIn] = useState(1);
  const [click, setClick] = useState(true);
  const [role, setRole] = useState<TakeRole>("main");
  const [seconds, setSeconds] = useState(0);
  const [countLeft, setCountLeft] = useState<number | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [progress, setProgress] = useState(0);
  const [calibrating, setCalibrating] = useState(false);
  // Calibration lives in localStorage; saving one bumps this so the screen reads it again.
  const [, bumpCalibration] = useState(0);
  const [headphonesOk, setHeadphonesOk] = useState(
    () => readStored("local", HEADPHONES_KEY, flag) === "1",
  );
  const [crashSafe, setCrashSafe] = useState(true);
  const recording = useRef<Session | null>(null);
  const firstControl = useRef<HTMLButtonElement>(null);

  useEffect(
    () => () => {
      mic?.close();
    },
    [mic],
  );

  // Arriving from the Next button ("Record a take") puts focus on the booth's first control.
  useEffect(() => {
    if (location.hash === BOOTH_HASH) {
      firstControl.current?.focus();
    }
  }, [location.hash]);

  // Leaving the booth drops anything it put on the shell: the take under review, the live clip.
  useEffect(
    () => () => {
      transport.removeSource(REVIEW_SOURCE_ID);
      setLiveTake(null);
      setRecording(null);
    },
    [transport, setLiveTake, setRecording],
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
  const measures = Math.max(1, grid?.downbeats_ms.length ?? 1);
  const startSection = sectionAtBar(studio.draft, startBar);

  async function prepareBeat() {
    setPrepareError(false);
    try {
      setPrepared(await session.prepare());
    } catch {
      setPrepareError(true);
    }
  }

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
          ? "The browser blocked the microphone. Allow it in the address bar, then try again."
          : error instanceof DOMException && error.name === "NotFoundError"
            ? "No microphone found."
            : "The microphone couldn't start. Check it is connected, then try again.",
      );
      return;
    }
    if (prepared === null) {
      await prepareBeat();
    }
  }

  function clearReview() {
    transport.removeSource(REVIEW_SOURCE_ID);
    setLiveTake(null);
    setReview(null);
    setPhase("setup");
  }

  function startRecording() {
    if (mic === null || prepared === null) {
      return;
    }
    transport.setLoop(null);
    transport.stop();
    const beatSeconds = beatId === null ? null : prepared.beat_seconds;
    const startMs = grid === null ? 0 : (grid.downbeats_ms[startBar - 1] ?? 0);
    const plan: RecordingPlan = {
      beatSeconds,
      grid,
      startMs,
      countInMeasures: grid === null ? 0 : countIn,
      click: grid !== null && click,
      clickGain: CLICK_GAIN,
    };
    const key = crypto.randomUUID();
    const peaks = new LivePeaks(mic.context.sampleRate);
    let pending: Float32Array[] = [];
    let index = 0;
    let lastFlush = 0;
    const started = mic.record(
      plan,
      (chunk) => {
        peaks.push(chunk);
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
      },
      (contextTime) => {
        transport.playAt(contextTime, startMs / MS_PER_SECOND);
      },
    );
    recording.current = {
      plan,
      beatStartFrame: started.beatStartFrame,
      key,
      captureAt: started.captureAt,
      beatAt: started.captureAt + started.countInSeconds,
      countInSeconds: started.countInSeconds,
      liveStartSeconds: beatSeconds === null ? 0 : startMs / MS_PER_SECOND - started.countInSeconds,
      role,
      peaks,
    };
    setSeconds(0);
    setCountLeft(plan.countInMeasures > 0 ? plan.countInMeasures * BEATS_PER_MEASURE : null);
    setPhase("recording");
    // Keeps the screen on while recording, where the browser supports it.
    if ("wakeLock" in navigator) {
      void navigator.wakeLock.request("screen").catch(() => undefined);
    }
  }

  function stopRecording() {
    const current = recording.current;
    if (mic === null || current === null) {
      return;
    }
    recording.current = null;
    const take = mic.finish(current.plan, current.beatStartFrame);
    transport.stop();
    const metadata: TakeMetadata = {
      source: "recorded",
      beat_id: beatId,
      role: current.role,
      draft_revision: studio.revision,
      lyric_scope: null,
      timing: {
        beat_anchor_ms: Math.round(take.beatAnchorMs),
        latency_ms: Math.min(1000, Math.max(0, latencyMs)),
        latency_source: saved === null ? "estimated" : "calibrated",
        start_measure: beatId === null ? null : startBar,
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
    const buffer = mic.context.createBuffer(1, Math.max(1, take.samples.length), take.sampleRate);
    buffer.getChannelData(0).set(take.samples);
    if (beatId !== null) {
      transport.setSource({
        id: REVIEW_SOURCE_ID,
        buffer,
        offset_seconds:
          (metadata.timing.beat_anchor_ms - metadata.timing.latency_ms) / MS_PER_SECOND,
        gain: 1,
        muted: false,
      });
    }
    setLiveTake({
      role: current.role,
      start_seconds: current.liveStartSeconds,
      peaks: current.peaks.peaks(),
      state: "review",
    });
    setCountLeft(null);
    setReview({ take, metadata, key: current.key });
    setPhase("review");
  }

  const tick = useEffectEvent(() => {
    const current = recording.current;
    if (mic === null || current === null) {
      return;
    }
    const now = mic.context.currentTime;
    const elapsed = now - current.captureAt;
    setSeconds(Math.max(0, elapsed));
    setCountLeft(
      countInBeatsLeft(
        now,
        current.beatAt,
        current.countInSeconds,
        current.plan.countInMeasures * BEATS_PER_MEASURE,
      ),
    );
    setLiveTake({
      role: current.role,
      start_seconds: current.liveStartSeconds,
      peaks: current.peaks.peaks(),
      state: "recording",
    });
    if (elapsed >= MAX_SECONDS) {
      stopRecording();
    }
  });
  const stopFromShell = useEffectEvent(() => {
    stopRecording();
  });

  // The timer only shows time; capture and its 10-minute stop run on the audio clock. While
  // recording, the transport bar's stop and Space end the take.
  useEffect(() => {
    if (phase !== "recording") {
      return;
    }
    const timer = window.setInterval(tick, TIMER_MS);
    setRecording({
      stop: () => {
        stopFromShell();
      },
    });
    return () => {
      window.clearInterval(timer);
      setRecording(null);
      // Leaving mid-take stops the beat too; after a stop this is a no-op.
      transport.stop();
    };
  }, [phase, setRecording, transport]);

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
          clearReview();
          if (again) {
            startRecording();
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
  const beatLoading = beatId !== null && prepared === null && mic !== null && !prepareError;
  const beatMissing = beatId !== null && prepared !== null && prepared.beat_seconds === null;
  const canRecord = mic !== null && phase === "setup" && prepared !== null && !beatMissing;

  return (
    <article
      aria-labelledby="booth-heading"
      className="flex flex-col gap-5 rounded-md border border-line bg-surface px-3 py-6 shadow-sm md:px-8 md:py-8"
    >
      <header className="flex flex-col gap-2">
        <p className="type-data text-ink-faint">{contextLine(takes, startBar, startSection)}</p>
        <h1 id="booth-heading" lang="ur-Latn" className="type-display text-ink">
          {boothHeading({
            filled_bars: filledBarCount(studio.draft),
            takes,
            start_section: startSection,
          })}
        </h1>
      </header>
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
        aria-label="Booth"
        className="flex flex-wrap items-center gap-4 rounded-md border border-line bg-page p-3"
      >
        {phase === "recording" ? (
          <Button
            variant="destructive"
            size="icon"
            className="size-16 shrink-0 rounded-full sm:size-16"
            aria-label="Stop recording"
            onClick={stopRecording}
          >
            <Square className="size-6 fill-current" aria-hidden />
          </Button>
        ) : (
          <Button
            ref={mic === null ? undefined : firstControl}
            size="icon"
            className="size-16 shrink-0 rounded-full bg-rec text-page hover:bg-rec hover:opacity-90 sm:size-16"
            aria-label="Record"
            disabled={!canRecord}
            onClick={startRecording}
          >
            <Circle className="size-6 fill-current" aria-hidden />
          </Button>
        )}
        <div className="flex min-w-[7rem] flex-col">
          {phase === "recording" ? (
            <span className="flex items-center gap-2 type-ui font-semibold text-rec">
              <span
                className="size-2.5 rounded-full bg-rec motion-safe:animate-pulse"
                aria-hidden
              />
              REC
            </span>
          ) : (
            <span className="type-label text-ink-soft">
              {phase === "review" ? "Take recorded" : "Ready"}
            </span>
          )}
          <span className="type-data text-lg text-ink" aria-live="off">
            {formatClock(
              phase === "review" && review !== null
                ? review.take.samples.length / review.take.sampleRate
                : seconds,
            )}
          </span>
        </div>
        <fieldset className="flex flex-wrap items-center gap-1" disabled={phase !== "setup"}>
          <legend className="sr-only">Lane to record on</legend>
          {TAKE_ROLES.map((item) => (
            <label
              key={item}
              className={cn(
                "flex min-h-9 cursor-pointer items-center rounded-full border px-3 type-ui",
                role === item ? "border-ink bg-ink text-page" : "border-line text-ink-soft",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
              )}
            >
              <input
                type="radio"
                name="take-role"
                className="sr-only"
                value={item}
                checked={role === item}
                onChange={() => {
                  setRole(item);
                }}
              />
              {ROLE_LABELS[item]}
            </label>
          ))}
        </fieldset>
        <p className="sr-only" aria-live="assertive">
          {phase === "recording"
            ? "Recording started"
            : phase === "review"
              ? "Recording stopped"
              : ""}
        </p>
      </section>

      <div
        className={cn(
          "relative rounded-md border bg-page",
          phase === "recording" ? "border-rec" : "border-line",
        )}
      >
        <Teleprompter
          draft={studio.draft}
          clock={barClock}
          startBar={startBar}
          disabled={phase !== "setup" || grid === null}
          onPickBar={(bar) => {
            setStartBar(Math.min(measures, bar));
          }}
        />
        {countLeft !== null && (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-page/80"
            aria-hidden
          >
            <span className="type-display text-[5rem] leading-none text-ink tabular-nums">
              {countLeft}
            </span>
          </div>
        )}
      </div>

      {phase === "recording" && (
        <section aria-label="Recording" className="flex flex-col gap-1">
          <p className="type-label text-ink-soft">
            {countLeft === null
              ? "Recording. Space or the stop button ends the take."
              : "Count-in: come in on the next bar."}
          </p>
          {seconds >= WARN_SECONDS && (
            <p className="type-label text-warning">30 seconds left: takes stop at 10 minutes.</p>
          )}
        </section>
      )}

      {phase === "review" && review !== null && (
        <section
          aria-label="Review"
          className="grid gap-3 rounded-md border border-line bg-page p-4"
        >
          <p className="type-body text-ink">
            Recorded {formatClock(review.take.samples.length / review.take.sampleRate)}.
          </p>
          <div className="flex flex-wrap gap-2">
            {beatId !== null && (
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
            )}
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
            <Button variant="ghost" disabled={save.isPending} onClick={clearReview}>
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

      <section
        aria-label="Before you record"
        className="grid gap-3 rounded-md border border-line bg-page p-4"
      >
        <p className="type-body text-ink">
          {beatId === null
            ? "No beat on this song: you'll record a cappella (no count-in, click or timing analysis)."
            : beat.data === undefined || beatLoading
              ? "Loading the beat…"
              : `Recording over “${beat.data.title}”${grid === null ? " (its grid isn't ready, so no count-in or click)" : ""}.`}
        </p>
        {beatMissing && (
          <p className="type-body text-ink-soft">
            The beat is still being processed. Record once it&apos;s ready, or reload the page.
          </p>
        )}
        {prepareError && (
          <p role="alert" className="type-body text-danger">
            Couldn&apos;t load the beat.{" "}
            <Button variant="link" size="dense" onClick={() => void prepareBeat()}>
              Try again
            </Button>
          </p>
        )}
        {mic === null ? (
          <div className="grid gap-2">
            <Button
              ref={firstControl}
              className="justify-self-start"
              onClick={() => void openMic(device)}
            >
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
                className={nativeSelectClass}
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
                disabled={phase === "recording"}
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
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1">
            <span className="type-label text-ink-soft">Start at bar</span>
            <select
              className={nativeSelectClass}
              value={startBar}
              disabled={grid === null || phase !== "setup"}
              onChange={(event) => {
                setStartBar(Number(event.target.value));
              }}
            >
              {Array.from({ length: measures }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="type-label text-ink-soft">Count-in</span>
            <select
              className={nativeSelectClass}
              value={countIn}
              disabled={grid === null || phase !== "setup"}
              onChange={(event) => {
                setCountIn(Number(event.target.value));
              }}
            >
              {[0, 1, 2].map((count) => (
                <option key={count} value={count}>
                  {count === 0 ? "None" : `${String(count)} measure${count === 1 ? "" : "s"}`}
                </option>
              ))}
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
        </div>
      </section>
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
    </article>
  );
}
