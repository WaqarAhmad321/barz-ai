import { useQuery } from "@tanstack/react-query";
import { Flag, Mic, Metronome } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { z } from "zod";
import { TAKE_ROLES, type Take, type TakeMetadata, type TakeRole } from "@barz/shared";
import { useTransport } from "@/shared/audio/transport-context";
import { usePeaks } from "@/shared/audio/use-peaks";
import { cn } from "@/shared/lib/utils";
import { useShortcut } from "@/shared/shortcuts/shortcuts-context";
import { filledBarCount, musicalBarStart } from "@/shared/studio/draft-bars";
import { LIVE_PEAKS_PER_SECOND, LivePeaks } from "@/shared/studio/live-take";
import { useStudio } from "@/shared/studio/studio-context";
import { useStudioSession, type PreparedSession } from "@/shared/studio/studio-session";
import { readStored, writeStored } from "@/shared/storage/device-storage";
import { Button } from "@/shared/ui/button";
import { Kbd } from "@/shared/ui/kbd";
import { Toggle } from "@/shared/ui/toggle";
import {
  contextLatency,
  Microphone,
  type CapturedTake,
  type HeadphoneMix,
  type RecordingPlan,
  type VoiceProcessing,
} from "../api/recorder";
import { songBeatAnalysisQuery, songBeatQuery } from "../api/recordings-api";
import { useSaveTake } from "../api/use-save-take";
import { loadCalibration, saveCalibration } from "../lib/calibration-store";
import {
  boothHeading,
  countInBeatsLeft,
  laneTakes,
  nextTakeNumber,
  ROLE_LABELS,
  sectionAtBar,
} from "../lib/booth";
import { dbToGain, headphoneDb } from "../lib/headphone-mix";
import {
  barStartMs,
  clampRange,
  cutPasses,
  fewestBars,
  moveRange,
  planPunch,
  rangeText,
  type PunchPlan,
  type PunchRange,
} from "../lib/punch";
import { loadProSettings, saveProSettings, type ProSettings } from "../lib/pro-settings";
import { browserFamily, estimateLatencyMs, inputKind, isWirelessLabel } from "../lib/capture-math";
import { appendChunk, removeTake, saveTakeMeta, storageAvailable } from "../lib/take-store";
import { BoothSettings } from "./booth-settings";
import { CalibrationDialog } from "./calibration-dialog";
import { HeadphoneControls } from "./headphone-controls";
import { InputControls } from "./input-controls";
import { InputMeter } from "./input-meter";
import { ProControls, ProControlsButton } from "./pro-controls";
import { PunchControls } from "./punch-controls";
import { RecordButton } from "./record-button";
import { RecoveryBanner } from "./recovery-banner";
import { ReviewBar } from "./review-bar";
import { Stage } from "./stage";
import type { LiveCapture } from "./stage-waveform";
import { useBarClock } from "@/shared/studio/bar-clock-context";

const MAX_SECONDS = 600;
const WARN_SECONDS = 570;
const FLUSH_SECONDS = 1;
const TIMER_MS = 100;
const BEATS_PER_MEASURE = 4;
const MS_PER_SECOND = 1000;
// Lets the capture's last blocks arrive before a punched take is closed.
const PUNCH_OUT_MARGIN_SECONDS = 0.05;
const LATENCY_MAX_MS = 1000;
const LOOP_PASSES_MAX = 10;
const CLICK_GAIN = 0.6;
const PERCENT = 100;
const REVIEW_SOURCE_ID = "booth-review";
const BOOTH_HASH = "#booth";
const DEVICE_KEY = "barz:record-device";
const HEADPHONES_KEY = "barz:headphones-ok";
const flag = z.enum(["1"]);
const deviceId = z.string().min(1);

type Phase = "setup" | "recording" | "review";

interface Review {
  readonly take: CapturedTake;
  readonly metadata: TakeMetadata;
  readonly key: string;
  readonly buffer: AudioBuffer;
  readonly start_seconds: number;
  // Its picture on the lane.
  readonly lane_start_seconds: number;
  readonly peaks: readonly number[];
}

// What was just recorded: one take, or one per pass of a loop. `crash_key` names the device's
// safety copy of the whole recording.
interface Reviewing {
  readonly takes: readonly Review[];
  readonly selected: number;
  readonly crash_key: string;
}

// A punched recording's own terms.
interface PunchSession {
  readonly plan: PunchPlan;
  readonly pass_ms: number;
  readonly looping: boolean;
}

interface Session {
  readonly plan: RecordingPlan;
  readonly beatStartFrame: number;
  readonly key: string;
  readonly captureAt: number;
  // When the artist comes in, and the count-in or pre-roll before it.
  readonly comeInAt: number;
  readonly leadSeconds: number;
  readonly leadBeats: number;
  readonly punch: PunchSession | null;
  readonly startBar: number;
  readonly liveStartSeconds: number;
  readonly role: TakeRole;
  readonly peaks: LivePeaks;
}

// Names the crash-safe chunks, so a take that never reached the server can be offered back.
function rememberTake(
  key: string,
  songId: string,
  sampleRate: number,
  metadata: TakeMetadata,
): Promise<void> {
  return saveTakeMeta({
    key,
    song_id: songId,
    sample_rate: sampleRate,
    metadata,
    saved_at: Date.now(),
  });
}

// The part of a looped recording's picture that belongs to one pass.
function passPeaks(peaks: readonly number[], index: number, passMs: number): number[] {
  const perPass = (passMs / MS_PER_SECOND) * LIVE_PEAKS_PER_SECOND;
  return peaks.slice(Math.round(index * perPass), Math.round((index + 1) * perPass));
}

function estimatedLatencyMs(): number {
  const latency = contextLatency();
  return estimateLatencyMs(latency.base, latency.output);
}

// The browser's own share of the way from the microphone to the headphones.
function monitorDelayMs(): number {
  const { base, output } = contextLatency();
  return Math.round((base + (output ?? 0)) * MS_PER_SECOND);
}

function headphoneMix(levels: ProSettings["headphones"], hearMyself: boolean): HeadphoneMix {
  return {
    clickGain: CLICK_GAIN * dbToGain(headphoneDb(levels.click_db)),
    voiceGain: hearMyself ? dbToGain(headphoneDb(levels.voice_db)) : 0,
    reverbGain: levels.reverb / PERCENT,
  };
}

const CHIP_CLASS =
  "border-line bg-transparent text-ink-soft data-[state=on]:border-ink-soft data-[state=on]:bg-raised data-[state=on]:text-ink disabled:opacity-60";

function LanePicker({
  role,
  disabled,
  onPick,
}: {
  role: TakeRole;
  disabled: boolean;
  onPick: (role: TakeRole) => void;
}) {
  return (
    <fieldset
      className="flex items-center rounded-full border border-line bg-surface p-1"
      disabled={disabled}
    >
      <legend className="sr-only">Lane to record on</legend>
      {TAKE_ROLES.map((item) => (
        <label
          key={item}
          className={cn(
            "flex h-9 items-center rounded-full px-3.5 whitespace-nowrap type-ui sm:h-8",
            role === item ? "bg-ink text-page" : "text-ink-soft",
            !disabled && "cursor-pointer",
            !disabled && role !== item && "hover:text-ink",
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
              onPick(item);
            }}
          />
          {ROLE_LABELS[item]}
        </label>
      ))}
    </fieldset>
  );
}

// What the artist should know before or while recording; nothing shows when all is well.
function BoothNotes({
  mic,
  asked,
  micError,
  noBeat,
  beatMissing,
  crashSafe,
  endingSoon,
  onRetryBeat,
}: {
  mic: Microphone | null;
  asked: VoiceProcessing;
  micError: string | null;
  noBeat: boolean;
  beatMissing: boolean;
  crashSafe: boolean;
  endingSoon: boolean;
  onRetryBeat: (() => void) | null;
}) {
  const processed =
    mic !== null &&
    ((mic.settings.echo_cancellation && !asked.echo_cancellation) ||
      (mic.settings.noise_suppression && !asked.noise_suppression) ||
      (mic.settings.auto_gain_control && !asked.auto_gain_control));
  const warnings = [
    endingSoon ? "30 seconds left: takes stop at 10 minutes." : null,
    mic !== null && isWirelessLabel(mic.label)
      ? "This looks like a Bluetooth device: expect extra delay and phone-quality sound."
      : null,
    processed
      ? "Your browser kept voice processing on; levels may pump and the sound may be thinner."
      : null,
    mic !== null && !crashSafe
      ? "Private browsing: a crash would lose this take before it is saved."
      : null,
  ].filter((text) => text !== null);
  if (
    warnings.length === 0 &&
    micError === null &&
    onRetryBeat === null &&
    !noBeat &&
    !beatMissing
  ) {
    return null;
  }
  return (
    <div className="grid shrink-0 justify-items-center gap-1 text-center type-label">
      {micError !== null && (
        <p role="alert" className="text-danger">
          {micError}
        </p>
      )}
      {onRetryBeat !== null && (
        <p role="alert" className="text-danger">
          Couldn&apos;t load the beat.{" "}
          <Button variant="link" size="dense" onClick={onRetryBeat}>
            Try again
          </Button>
        </p>
      )}
      {noBeat && (
        <p className="text-ink-soft">
          Record without a beat: just your voice, with no count-in, click or timing analysis.
        </p>
      )}
      {beatMissing && (
        <p className="text-ink-soft">
          The beat is still being prepared. You can record as soon as it&apos;s ready.
        </p>
      )}
      {warnings.map((text) => (
        <p key={text} className="text-warning">
          {text}
        </p>
      ))}
    </div>
  );
}

// app-ui.md → Studio v2 → Record (Booth): the stage, count-in and record control over the shell's
// transport. One clock: the beat plays from the transport, started on the audio-context
// time the capture and the count-in were scheduled against.
export function Booth({ takes }: { takes: readonly Take[] }) {
  const studio = useStudio();
  const session = useStudioSession();
  const { setLiveTake, setRecording, hushLane, setLaneTrims } = session;
  const transport = useTransport();
  const location = useLocation();
  const songId = studio.song_id;
  const beatLink = studio.song.beat;
  const beatId = beatLink?.id ?? null;
  const barClock = useBarClock();
  const beat = useQuery({ ...songBeatQuery(beatId ?? ""), enabled: beatId !== null });
  const analysis = useQuery({ ...songBeatAnalysisQuery(beatId ?? ""), enabled: beatId !== null });
  const grid = analysis.data?.analysis?.grid ?? null;
  // Until the grid is read a take would start without its count-in, click or start bar.
  const gridPending = beatId !== null && analysis.isPending;
  const save = useSaveTake(songId);
  const [mic, setMic] = useState<Microphone | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedSession | null>(null);
  const [prepareError, setPrepareError] = useState(false);
  // The microphone and the beat are being made ready; recording waits for both.
  const [opening, setOpening] = useState(false);
  const [live, setLive] = useState<LiveCapture | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState<string | null>(() =>
    readStored("local", DEVICE_KEY, deviceId),
  );
  const [phase, setPhase] = useState<Phase>("setup");
  const [songStartBar, setSongStartBar] = useState(1);
  const [countInOn, setCountInOn] = useState(true);
  const [countInMeasures, setCountInMeasures] = useState(1);
  const [click, setClick] = useState(true);
  const [role, setRole] = useState<TakeRole>("main");
  const [seconds, setSeconds] = useState(0);
  const [countLeft, setCountLeft] = useState<number | null>(null);
  const [review, setReview] = useState<Reviewing | null>(null);
  const [progress, setProgress] = useState(0);
  const [calibrating, setCalibrating] = useState(false);
  // Calibration lives in localStorage; saving one bumps this so the screen reads it again.
  const [, bumpCalibration] = useState(0);
  const [headphonesOk, setHeadphonesOk] = useState(
    () => readStored("local", HEADPHONES_KEY, flag) === "1",
  );
  const [crashSafe, setCrashSafe] = useState(true);
  const [pro, setPro] = useState(loadProSettings);
  const [punchOn, setPunchOn] = useState(false);
  const [loopOn, setLoopOn] = useState(false);
  const [pass, setPass] = useState(1);
  const [hearMyself, setHearMyself] = useState(false);
  const recording = useRef<Session | null>(null);
  const recordControl = useRef<HTMLButtonElement>(null);
  const onPage = useRef(false);

  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);

  useEffect(
    () => () => {
      mic?.close();
    },
    [mic],
  );

  const { headphones } = pro;
  useEffect(() => {
    mic?.setHeadphones(headphoneMix(headphones, hearMyself));
  }, [mic, headphones, hearMyself]);

  // The beat's level here is this page's own trim on the transport; leaving gives it back.
  const beatDb = headphones.beat_db;
  useEffect(() => {
    setLaneTrims({ beat: headphoneDb(beatDb) });
    return () => {
      setLaneTrims(null);
    };
  }, [beatDb, setLaneTrims]);

  // Arriving from the Next button ("Record a take") puts focus on the record button, once it can
  // take it.
  useEffect(() => {
    if (location.hash === BOOTH_HASH && !gridPending) {
      recordControl.current?.focus();
    }
  }, [location.hash, gridPending]);

  // Leaving the booth drops anything it put on the shell: the take under review, the live clip.
  const leave = useEffectEvent(() => {
    transport.removeSource(REVIEW_SOURCE_ID);
    setLiveTake(null);
    setRecording(null);
    hushLane(null);
  });
  useEffect(
    () => () => {
      leave();
    },
    [],
  );

  // The beat and the takes load on arrival, so the first press of play or record starts at once.
  const beatFileId = beat.data?.files.sync_id ?? null;
  const loadAhead = useEffectEvent(() => {
    session.prepare().then(setPrepared, () => undefined);
  });
  useEffect(() => {
    loadAhead();
  }, [beatId, beatFileId]);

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
  const latencyMs = saved?.latency_ms ?? estimatedLatencyMs();
  const measures = Math.max(1, grid?.downbeats_ms.length ?? 1);
  const punchLimits = { measures, fewest: grid === null ? 1 : fewestBars(grid) };
  const punchRange = clampRange(pro.punch, punchLimits);
  const punching = punchOn && grid !== null;
  const startBar = punching ? punchRange.from : songStartBar;
  const startSection = sectionAtBar(studio.draft, startBar);

  const { from: punchFrom, to: punchTo } = punchRange;
  const punchStage = useMemo(
    () =>
      grid === null || !punching
        ? null
        : {
            label: rangeText({ from: punchFrom, to: punchTo }),
            start_seconds: barStartMs(grid, punchFrom) / MS_PER_SECOND,
            end_seconds: barStartMs(grid, punchTo + 1) / MS_PER_SECOND,
          },
    [grid, punching, punchFrom, punchTo],
  );

  const beatPeaks = usePeaks(beat.data?.files.peaks_id ?? null);
  const laneTake = laneTakes(takes, role).find((take) => take.files.peaks_id !== null) ?? null;
  const takePeaks = usePeaks(laneTake?.files.peaks_id ?? null);
  const voicePeaks = takePeaks.kind === "ready" ? takePeaks.peaks : null;
  const voiceStart = (laneTake?.offset_ms ?? 0) / MS_PER_SECOND;
  const voice = useMemo(
    () => (voicePeaks === null ? null : { peaks: voicePeaks, start_seconds: voiceStart }),
    [voicePeaks, voiceStart],
  );

  function changePro(next: ProSettings) {
    setPro(next);
    saveProSettings(next);
  }

  // Gain moves on the open microphone; the browser only changes its processing on a new one.
  function changeInput(next: ProSettings["input"]) {
    const reopen =
      next.echo_cancellation !== pro.input.echo_cancellation ||
      next.noise_suppression !== pro.input.noise_suppression ||
      next.auto_gain_control !== pro.input.auto_gain_control;
    changePro({ ...pro, input: next });
    if (mic === null) {
      return;
    }
    if (reopen) {
      void readyBooth(device, next);
    } else {
      mic.setInputGain(dbToGain(next.gain_db));
    }
  }

  function togglePanel() {
    changePro({ ...pro, open: !pro.open });
  }

  function showBar(bar: number) {
    if (barClock !== null) {
      transport.seek(musicalBarStart(barClock, bar - 1));
    }
  }

  function setPunchRange(range: PunchRange) {
    changePro({ ...pro, punch: { ...pro.punch, ...range } });
    showBar(range.from);
  }

  function togglePunch(on: boolean) {
    setPunchOn(on);
    showBar(on ? punchRange.from : songStartBar);
  }

  async function prepareBeat(): Promise<PreparedSession | null> {
    setPrepareError(false);
    try {
      const next = await session.prepare();
      setPrepared(next);
      return next;
    } catch {
      setPrepareError(true);
      return null;
    }
  }

  async function openMic(id: string | null, input = pro.input): Promise<Microphone | null> {
    setMicError(null);
    try {
      mic?.close();
      const opened = await Microphone.open(id, input, dbToGain(input.gain_db));
      opened.setHeadphones(headphoneMix(headphones, hearMyself));
      setMic(opened);
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((entry) => entry.kind === "audioinput"));
      setCrashSafe(await storageAvailable());
      return opened;
    } catch (error) {
      setMic(null);
      setMicError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "The browser blocked the microphone. Allow it in the address bar, then try again."
          : error instanceof DOMException && error.name === "NotFoundError"
            ? "No microphone found."
            : "The microphone couldn't start. Check it is connected, then try again.",
      );
      return null;
    }
  }

  async function readyBooth(id: string | null, input = pro.input) {
    setOpening(true);
    const opened = await openMic(id, input);
    const ready = opened === null ? null : (prepared ?? (await prepareBeat()));
    setOpening(false);
    return opened === null || ready === null ? null : { mic: opened, prepared: ready };
  }

  // One press is enough on a fresh page: the microphone and the beat open first, then it records.
  async function record() {
    if (mic !== null && prepared !== null) {
      startRecording(mic, prepared);
      return;
    }
    const ready = await readyBooth(device);
    if (!onPage.current) {
      ready?.mic.close();
      return;
    }
    if (ready !== null && !lacksBeat(ready.prepared)) {
      startRecording(ready.mic, ready.prepared);
    }
  }

  function lacksBeat(ready: PreparedSession): boolean {
    return beatId !== null && ready.beat_seconds === null;
  }

  function pickStartBar(bar: number) {
    const next = Math.min(measures, bar);
    if (punching) {
      setPunchRange(moveRange(punchRange, next, punchLimits));
      return;
    }
    setSongStartBar(next);
    showBar(next);
  }

  function clearReview() {
    transport.stop();
    transport.removeSource(REVIEW_SOURCE_ID);
    hushLane(null);
    setLiveTake(null);
    setReview(null);
    setSeconds(0);
    setPhase("setup");
  }

  // A discarded take goes for good: its crash copy would come back as an unsaved recording.
  function discard() {
    if (review !== null) {
      removeTake(review.crash_key).catch(() => undefined);
    }
    clearReview();
  }

  // Puts one recorded take on the transport and on its lane.
  function showReview(item: Review) {
    transport.setSource({
      id: REVIEW_SOURCE_ID,
      buffer: item.buffer,
      offset_seconds: item.start_seconds,
      gain: 1,
      muted: false,
    });
    setLiveTake({
      role,
      start_seconds: item.lane_start_seconds,
      peaks: item.peaks,
      state: "review",
    });
  }

  function selectPass(index: number) {
    const item = review?.takes[index];
    if (review === null || item === undefined) {
      return;
    }
    transport.stop();
    setReview({ ...review, selected: index });
    showReview(item);
  }

  function startRecording(openedMic: Microphone, ready: PreparedSession) {
    transport.stop();
    transport.setLoop(null);
    hushLane(role);
    const beatSeconds = beatId === null ? null : ready.beat_seconds;
    const punch =
      punching && beatSeconds !== null
        ? planPunch(grid, punchRange, pro.punch.pre_roll, beatSeconds)
        : null;
    const looping = punch !== null && loopOn;
    const loopRegion = looping
      ? { start: punch.in_ms / MS_PER_SECOND, end: punch.out_ms / MS_PER_SECOND }
      : null;
    const passMs = punch === null ? 0 : punch.out_ms - punch.in_ms;
    const startMs = punch?.start_ms ?? (grid === null ? 0 : (grid.downbeats_ms[startBar - 1] ?? 0));
    const plan: RecordingPlan = {
      beatSeconds,
      grid,
      startMs,
      countInMeasures:
        punch?.count_in_measures ?? (grid === null || !countInOn ? 0 : countInMeasures),
      click: grid !== null && click,
      // Kept a little past the out point: the voice arrives one round trip late, and stopping
      // cuts each pass by the round trip measured then.
      keepMs:
        punch === null
          ? null
          : {
              from: punch.in_ms,
              to: punch.in_ms + passMs * (looping ? LOOP_PASSES_MAX : 1) + LATENCY_MAX_MS,
            },
      loopMs: looping ? { from: punch.in_ms, to: punch.out_ms } : null,
    };
    const key = crypto.randomUUID();
    const peaks = new LivePeaks(openedMic.context.sampleRate);
    let pending: Float32Array[] = [];
    let index = 0;
    let lastFlush = 0;
    const started = openedMic.record(
      plan,
      (chunk) => {
        peaks.push(chunk);
        pending.push(chunk);
        const now = openedMic.context.currentTime;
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
        transport.setLoop(loopRegion);
        transport.playAt(contextTime, startMs / MS_PER_SECOND);
      },
    );
    const captureStartSeconds =
      beatSeconds === null ? 0 : startMs / MS_PER_SECOND - started.countInSeconds;
    const beatAt = started.captureAt + started.countInSeconds;
    const preRollSeconds = punch === null ? 0 : (punch.in_ms - startMs) / MS_PER_SECOND;
    const leadBeats =
      BEATS_PER_MEASURE * (punch === null ? plan.countInMeasures : pro.punch.pre_roll);
    recording.current = {
      plan,
      beatStartFrame: started.beatStartFrame,
      key,
      captureAt: started.captureAt,
      comeInAt: beatAt + preRollSeconds,
      leadSeconds: started.countInSeconds + preRollSeconds,
      leadBeats,
      punch:
        punch === null || grid === null
          ? null
          : {
              plan: punch,
              pass_ms: passMs,
              looping,
            },
      startBar,
      liveStartSeconds: punch === null ? captureStartSeconds : punch.in_ms / MS_PER_SECOND,
      role,
      peaks,
    };
    setLive({
      context: openedMic.context,
      capture_at: started.captureAt,
      start_seconds: captureStartSeconds,
      loop: loopRegion,
    });
    setSeconds(0);
    setPass(1);
    setCountLeft(leadBeats > 0 ? leadBeats : null);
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
    setLive(null);
    const captured = mic.finish(current.plan, current.beatStartFrame);
    transport.stop();
    transport.setLoop(null);
    setCountLeft(null);
    const latency = Math.min(LATENCY_MAX_MS, Math.max(0, latencyMs));
    const metadataFor = (anchorMs: number): TakeMetadata => ({
      source: "recorded",
      beat_id: beatId,
      role: current.role,
      draft_revision: studio.revision,
      lyric_scope: null,
      timing: {
        beat_anchor_ms: Math.round(anchorMs),
        latency_ms: latency,
        latency_source: saved === null ? "estimated" : "calibrated",
        start_measure: beatId === null ? null : current.startBar,
      },
      capture: {
        browser_family: browserFamily(navigator.userAgent),
        context_sample_rate_hz: captured.sampleRate,
        input_kind: inputKind(mic.label),
        applied: mic.settings,
        count_in_measures: current.plan.countInMeasures,
        click: current.plan.click,
      },
    });
    const reviewOf = (
      take: CapturedTake,
      key: string,
      lane: Pick<Review, "lane_start_seconds" | "peaks">,
    ): Review => {
      const buffer = mic.context.createBuffer(1, Math.max(1, take.samples.length), take.sampleRate);
      buffer.getChannelData(0).set(take.samples);
      return {
        take,
        metadata: metadataFor(take.beatAnchorMs),
        key,
        buffer,
        start_seconds:
          beatId === null ? 0 : (Math.round(take.beatAnchorMs) - latency) / MS_PER_SECOND,
        ...lane,
      };
    };
    const peaks = current.peaks.peaks();
    const { punch } = current;
    const recorded =
      punch === null
        ? [
            reviewOf(captured, current.key, {
              lane_start_seconds: current.liveStartSeconds,
              peaks,
            }),
          ]
        : cutPasses({
            samples: captured.samples.length,
            sample_rate: captured.sampleRate,
            latency_ms: latency,
            pass_ms: punch.pass_ms,
          }).map(({ from, to }, index) =>
            reviewOf(
              {
                samples: captured.samples.slice(from, to),
                sampleRate: captured.sampleRate,
                beatAnchorMs: punch.plan.in_ms + latency,
              },
              crypto.randomUUID(),
              {
                lane_start_seconds: current.liveStartSeconds,
                peaks: passPeaks(peaks, index, punch.pass_ms),
              },
            ),
          );
    const last = recorded.at(-1);
    if (last === undefined) {
      // Stopped during the pre-roll: nothing was recorded, so there is nothing to review.
      removeTake(current.key).catch(() => undefined);
      clearReview();
      return;
    }
    if (crashSafe) {
      rememberTake(
        current.key,
        songId,
        captured.sampleRate,
        metadataFor(captured.beatAnchorMs),
      ).catch(() => {
        setCrashSafe(false);
      });
    }
    showReview(last);
    setReview({ takes: recorded, selected: recorded.length - 1, crash_key: current.key });
    setPhase("review");
  }

  const tick = useEffectEvent(() => {
    const current = recording.current;
    if (mic === null || current === null) {
      return;
    }
    const now = mic.context.currentTime;
    const elapsed = now - current.captureAt;
    const { punch } = current;
    const passSeconds = punch === null ? 0 : punch.pass_ms / MS_PER_SECOND;
    const sung = now - current.comeInAt;
    const passIndex = punch === null ? 0 : Math.max(0, Math.floor(sung / passSeconds));
    const passesLeft = punch?.looping === true ? LOOP_PASSES_MAX : 1;
    setSeconds(Math.max(0, punch === null ? elapsed : sung));
    setPass(Math.min(passesLeft, passIndex + 1));
    setCountLeft(countInBeatsLeft(now, current.comeInAt, current.leadSeconds, current.leadBeats));
    const peaks = current.peaks.peaks();
    setLiveTake({
      role: current.role,
      start_seconds: current.liveStartSeconds,
      peaks: punch === null ? peaks : passPeaks(peaks, passIndex, punch.pass_ms),
      state: "recording",
    });
    const punchedOut =
      punch !== null &&
      sung >= passSeconds * passesLeft + latencyMs / MS_PER_SECOND + PUNCH_OUT_MARGIN_SECONDS;
    if (elapsed >= MAX_SECONDS || punchedOut) {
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
      // Leaving mid-take stops the beat and its loop too; after a stop this is a no-op.
      transport.stop();
      transport.setLoop(null);
    };
  }, [phase, setRecording, transport]);

  // Saves the takes one after another; a failed one stays in review with those after it.
  function keep(items: readonly Review[], crashKey: string, again: boolean) {
    const [item, ...rest] = items;
    if (item === undefined) {
      return;
    }
    save.mutate(
      {
        samples: item.take.samples,
        sampleRate: item.take.sampleRate,
        metadata: item.metadata,
        key: item.key,
        onProgress: setProgress,
      },
      {
        onSuccess: (created) => {
          session.keepLocalTake(created.id, item.buffer);
          if (rest.length > 0) {
            setReview({ takes: rest, selected: rest.length - 1, crash_key: crashKey });
            keep(rest, crashKey, again);
            return;
          }
          if (item.key !== crashKey) {
            removeTake(crashKey).catch(() => undefined);
          }
          clearReview();
          if (again && mic !== null && prepared !== null) {
            startRecording(mic, prepared);
          }
        },
      },
    );
  }

  const beatMissing = beat.data !== undefined && beatFileId === null;
  const canRecord = phase === "setup" && !opening && !beatMissing && !gridPending;
  const timed = grid !== null && phase === "setup";

  useShortcut({
    keys: "r",
    scope: "Record",
    description: "Record, or stop the take",
    enabled: canRecord || phase === "recording",
    handler: () => {
      if (phase === "recording") {
        stopRecording();
      } else {
        void record();
      }
    },
  });

  useShortcut({
    keys: "p",
    scope: "Record",
    description: "Open or close the pro controls",
    handler: togglePanel,
  });

  const reviewed = review?.takes[review.selected] ?? null;
  const reviewSeconds =
    reviewed === null ? null : reviewed.take.samples.length / reviewed.take.sampleRate;

  return (
    <section aria-label="Booth" className="flex min-h-0 min-w-0 flex-col gap-4">
      <h1 lang="ur-Latn" className="sr-only">
        {boothHeading({
          filled_bars: filledBarCount(studio.draft),
          takes,
          start_section: startSection,
        })}
      </h1>
      <RecoveryBanner songId={songId} />
      {!headphonesOk && (
        <div
          role="note"
          className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface py-1.5 pr-1.5 pl-4 type-label text-ink-soft"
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

      <Stage
        draft={studio.draft}
        clock={barClock}
        startBar={startBar}
        role={role}
        takeNumber={nextTakeNumber(takes)}
        phase={phase}
        seconds={reviewSeconds ?? seconds}
        countLeft={countLeft}
        canPickBar={timed}
        onPickBar={pickStartBar}
        beat={beatPeaks.kind === "ready" ? beatPeaks.peaks : null}
        voice={voice}
        live={live}
        punch={punchStage}
      />

      {pro.open && (
        <ProControls>
          <PunchControls
            on={punching}
            onToggle={togglePunch}
            range={punchRange}
            onRange={setPunchRange}
            preRoll={pro.punch.pre_roll}
            onPreRoll={(bars) => {
              changePro({ ...pro, punch: { ...pro.punch, pre_roll: bars } });
            }}
            loop={loopOn}
            onLoop={setLoopOn}
            limits={punchLimits}
            available={grid !== null}
            disabled={phase !== "setup"}
          />
          <HeadphoneControls
            mix={headphones}
            onMix={(next) => {
              changePro({ ...pro, headphones: next });
            }}
            listening={hearMyself}
            onListen={(on) => {
              setHearMyself(on);
              if (on && mic === null) {
                void readyBooth(device);
              }
            }}
            delayMs={mic === null ? null : monitorDelayMs()}
            wireless={mic !== null && isWirelessLabel(mic.label)}
          />
          <InputControls
            mic={mic}
            input={pro.input}
            onInput={changeInput}
            latencyText={`round trip ${String(latencyMs)} ms ${saved === null ? "estimated" : "measured"}`}
            disabled={phase !== "setup" || opening}
          />
        </ProControls>
      )}

      <BoothNotes
        mic={mic}
        asked={pro.input}
        micError={micError}
        noBeat={beatId === null}
        beatMissing={beatMissing}
        crashSafe={crashSafe}
        endingSoon={phase === "recording" && seconds >= WARN_SECONDS}
        onRetryBeat={prepareError ? () => void prepareBeat() : null}
      />

      {phase === "review" && review !== null && reviewed !== null && reviewSeconds !== null ? (
        <ReviewBar
          seconds={reviewSeconds}
          startSeconds={reviewed.start_seconds}
          overBeat={beatId !== null}
          savingSince={save.isPending ? save.submittedAt : null}
          progress={progress}
          error={save.error}
          onKeep={() => {
            keep(review.takes, review.crash_key, false);
          }}
          onKeepAndRecord={() => {
            keep(review.takes, review.crash_key, true);
          }}
          onDiscard={discard}
          passes={
            review.takes.length === 1
              ? null
              : {
                  count: review.takes.length,
                  selected: review.selected,
                  onSelect: selectPass,
                  onKeepSelected: () => {
                    keep([reviewed], review.crash_key, false);
                  },
                }
          }
        />
      ) : (
        <div className="flex shrink-0 flex-col items-center gap-4 @min-[760px]:grid @min-[760px]:min-h-[116px] @min-[760px]:grid-cols-[1fr_auto_1fr] @min-[760px]:items-start">
          <div className="flex items-center gap-2 @min-[760px]:pt-5">
            <LanePicker role={role} disabled={phase !== "setup"} onPick={setRole} />
            <BoothSettings
              beatTitle={beat.data?.title ?? null}
              hasGrid={grid !== null}
              disabled={phase !== "setup"}
              mic={
                mic === null
                  ? null
                  : {
                      devices,
                      device,
                      latency_ms: latencyMs,
                      calibration: saved === null ? "none" : saved.stale ? "stale" : "fresh",
                    }
              }
              onDevice={(next) => {
                setDevice(next);
                if (next !== null) {
                  writeStored("local", DEVICE_KEY, next);
                }
                void readyBooth(next);
              }}
              onCalibrate={() => {
                // The monitor would play the test chirps a second time.
                setHearMyself(false);
                setCalibrating(true);
              }}
              measures={measures}
              startBar={startBar}
              onStartBar={pickStartBar}
              countInMeasures={countInMeasures}
              onCountInMeasures={(count) => {
                setCountInMeasures(count);
                setCountInOn(true);
              }}
            />
            <ProControlsButton open={pro.open} onToggle={togglePanel} />
          </div>
          <div className="order-first flex flex-col items-center gap-2 @min-[760px]:order-none">
            <RecordButton
              ref={recordControl}
              recording={phase === "recording"}
              disabled={phase !== "recording" && !canRecord}
              onPress={() => {
                if (phase === "recording") {
                  stopRecording();
                } else {
                  void record();
                }
              }}
            />
            {/* Takes no width of its own, so a longer caption never moves the button. */}
            <div className="flex h-6 w-0 items-center justify-center whitespace-nowrap">
              {phase === "recording" ? (
                <section aria-label="Recording">
                  <p className="type-label text-ink">
                    {punching
                      ? countLeft === null
                        ? loopOn
                          ? `Pass ${String(pass)} of ${rangeText(punchRange)}. Space or R ends.`
                          : `Recording ${rangeText(punchRange)}. Stops by itself.`
                        : `Pre-roll: come in on bar ${String(punchRange.from)}.`
                      : countLeft === null
                        ? "Recording. Space or R ends the take."
                        : "Count-in: come in on the next bar."}
                  </p>
                </section>
              ) : (
                <p className="flex items-center gap-1.5 type-label text-ink-soft">
                  {opening ? (
                    "Getting the booth ready…"
                  ) : (
                    <>
                      Record{" "}
                      <span aria-hidden className="pointer-coarse:hidden">
                        ·
                      </span>{" "}
                      <Kbd keys={["R"]} className="pointer-coarse:hidden" />
                    </>
                  )}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 @min-[760px]:flex-nowrap @min-[760px]:justify-end @min-[760px]:pt-5">
            <Toggle
              className={CHIP_CLASS}
              pressed={countInOn && grid !== null && !punching}
              disabled={!timed || punching}
              title={punching ? "The pre-roll leads you in while punch is on" : undefined}
              onPressedChange={setCountInOn}
            >
              <Flag aria-hidden />
              Count-in
            </Toggle>
            <Toggle
              className={CHIP_CLASS}
              pressed={click && grid !== null}
              disabled={!timed}
              onPressedChange={setClick}
            >
              <Metronome aria-hidden />
              Click
            </Toggle>
            {mic === null ? (
              <Button
                variant="ghost"
                className="rounded-full"
                disabled={opening}
                onClick={() => void readyBooth(device)}
              >
                <Mic className="size-4" aria-hidden />
                {micError === null ? "Use my microphone" : "Try again"}
              </Button>
            ) : (
              !pro.open && <InputMeter mic={mic} gainDb={pro.input.gain_db} />
            )}
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="assertive">
        {phase === "recording"
          ? "Recording started"
          : phase === "review"
            ? "Recording stopped"
            : ""}
      </p>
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
    </section>
  );
}
