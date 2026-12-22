import { useEffect, useEffectEvent, useRef } from "react";
import { rulerTicks } from "@/shared/audio/musical-time";
import type { PeaksDocument } from "@/shared/audio/peaks";
import { positionAt, type LoopRegion } from "@/shared/audio/transport-clock";
import { useThemeVersion } from "@/shared/audio/peaks-drawing";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { barSeconds, type BarClock } from "@/shared/studio/draft-bars";
import { LIVE_PEAKS_PER_SECOND } from "@/shared/studio/live-take";
import { useStudioSession } from "@/shared/studio/studio-session";
import { levelBetween, stageStart, type PeakTrack } from "../lib/stage-view";

const BAR_PX = 3;
const BAR_PITCH_PX = 5;
const BAR_RADIUS_PX = 1.5;
const MIN_BAR_PX = 2;
const NARROW_PX = 640;
const BARS_SHOWN = 5;
const BARS_SHOWN_NARROW = 3;
const SECONDS_SHOWN = 12;
const SECONDS_SHOWN_NARROW = 7;
const LABEL_FONT_PX = 12;
const LABEL_INSET_PX = 7;
const LABEL_BOTTOM_PX = 11;
const PLAYHEAD_PX = 2;
// Shares of the stage's height: the beat behind the lower lyrics, the voice in its own band.
const GRID_TOP = 0.46;
const BEAT_TICK_TOP = 0.95;
const BEAT_TICK_ALPHA = 0.7;
const BEAT_BAND = { centre: 0.6, half: 0.16 } as const;
const VOICE_BAND = { centre: 0.82, half: 0.1 } as const;
const BEAT_ALPHA = 0.15;
const BEAT_PLAYED_ALPHA = 0.24;
const AHEAD_ALPHA = 0.5;
// Under the lyrics, over the voice's band.
const PUNCH_TOP = 0.7;
const PUNCH_FILL_ALPHA = 0.08;
const PUNCH_EDGE_PX = 2;
const PUNCH_FLAG = { width: 30, height: 18, text_y: 13 } as const;

// A take being captured: its place on the transport and the audio-context time it started at, so
// the playhead also runs through the count-in, before the transport moves.
export interface LiveCapture {
  readonly context: BaseAudioContext;
  readonly capture_at: number;
  readonly start_seconds: number;
  // A looped take: the playhead goes back to `start` each time it reaches `end`.
  readonly loop: LoopRegion | null;
}

export interface StageVoice {
  readonly peaks: PeaksDocument;
  readonly start_seconds: number;
}

// The bars a punched take records.
export interface StagePunch {
  readonly label: string;
  readonly start_seconds: number;
  readonly end_seconds: number;
}

interface Band {
  readonly centre: number;
  readonly half: number;
}

interface Tone {
  readonly color: string;
  readonly alpha: number;
}

// The punched bars as a marked range: a light fill between an IN edge and an OUT edge.
function drawPunch(
  context: CanvasRenderingContext2D,
  range: {
    readonly from: number;
    readonly to: number;
    readonly top: number;
    readonly height: number;
    readonly color: string;
    readonly text: string;
  },
) {
  const { from, to, top, height, color, text } = range;
  context.fillStyle = color;
  context.globalAlpha = PUNCH_FILL_ALPHA;
  context.fillRect(from, top, to - from, height - top);
  context.globalAlpha = 1;
  const flags = [
    { label: "IN", edge: from, flag: from },
    { label: "OUT", edge: to - PUNCH_EDGE_PX, flag: to - PUNCH_FLAG.width },
  ];
  for (const { label, edge, flag } of flags) {
    context.fillStyle = color;
    context.fillRect(edge, top, PUNCH_EDGE_PX, height - top);
    context.fillRect(flag, top, PUNCH_FLAG.width, PUNCH_FLAG.height);
    context.fillStyle = text;
    context.textAlign = "center";
    context.fillText(label, flag + PUNCH_FLAG.width / 2, top + PUNCH_FLAG.text_y);
    context.textAlign = "start";
  }
}

// The stage's picture of the music: the beat dim, the voice bright up to the playhead, bar lines
// and bar numbers, drawn on one canvas so playing and recording never render React.
export function StageWaveform({
  beat,
  voice,
  clock,
  live,
  punch,
}: {
  beat: PeaksDocument | null;
  voice: StageVoice | null;
  clock: BarClock | null;
  live: LiveCapture | null;
  punch: StagePunch | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const transport = useTransport();
  const snapshot = useTransportState();
  const { getLiveTake, subscribeLiveTake } = useStudioSession();
  const themeVersion = useThemeVersion();
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");

  const draw = useEffectEvent(() => {
    const element = canvas.current;
    const context = element?.getContext("2d") ?? null;
    if (element === null || context === null || element.clientWidth === 0) {
      return;
    }
    const width = element.clientWidth;
    const height = element.clientHeight;
    const ratio = window.devicePixelRatio;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (element.width !== pixelWidth || element.height !== pixelHeight) {
      element.width = pixelWidth;
      element.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const style = getComputedStyle(element);
    const token = (name: string) => style.getPropertyValue(name).trim();

    const liveTake = getLiveTake();
    const voiceTrack: PeakTrack | null =
      liveTake !== null
        ? {
            data: liveTake.peaks,
            peaks_per_second: LIVE_PEAKS_PER_SECOND,
            start_seconds: liveTake.start_seconds,
          }
        : voice === null
          ? null
          : {
              data: voice.peaks.data,
              peaks_per_second: voice.peaks.peaks_per_second,
              start_seconds: voice.start_seconds,
            };
    const beatTrack: PeakTrack | null =
      beat === null
        ? null
        : { data: beat.data, peaks_per_second: beat.peaks_per_second, start_seconds: 0 };

    const narrow = width < NARROW_PX;
    const visible =
      clock === null
        ? narrow
          ? SECONDS_SHOWN_NARROW
          : SECONDS_SHOWN
        : barSeconds(clock.bpm) * (narrow ? BARS_SHOWN_NARROW : BARS_SHOWN);
    const pixelsPerSecond = width / visible;
    const head =
      live === null
        ? transport.position()
        : positionAt(live.context.currentTime, {
            contextStart: live.capture_at,
            positionAtStart: live.start_seconds,
            loop: live.loop,
          });
    const start = stageStart(head, visible, voiceTrack?.start_seconds ?? 0, still);
    const headX = (head - start) * pixelsPerSecond;

    context.fillStyle = token("--line");
    context.font = `500 ${String(LABEL_FONT_PX)}px ${style.fontFamily}`;
    const ticks = rulerTicks({
      startSeconds: start,
      endSeconds: start + visible,
      pixelsPerSecond,
      bpm: clock?.bpm ?? null,
      originSeconds: clock?.origin_seconds ?? 0,
    });
    for (const tick of ticks) {
      const top = tick.kind === "beat" ? BEAT_TICK_TOP : GRID_TOP;
      const x = Math.round((tick.seconds - start) * pixelsPerSecond);
      context.globalAlpha = tick.kind === "beat" ? BEAT_TICK_ALPHA : 1;
      context.fillRect(x, top * height, 1, height * (1 - top));
    }
    context.globalAlpha = 1;
    context.fillStyle = token("--ink-faint");
    for (const tick of ticks) {
      if (tick.label !== null) {
        const x = (tick.seconds - start) * pixelsPerSecond + LABEL_INSET_PX;
        context.fillText(tick.label, x, height - LABEL_BOTTOM_PX);
      }
    }

    // Bars sit on fixed times, not fixed pixels, so they glide instead of flickering.
    const slot = BAR_PITCH_PX / pixelsPerSecond;
    const drawTrack = (track: PeakTrack, band: Band, played: Tone, ahead: Tone | null) => {
      for (const behind of [true, false]) {
        const tone = behind ? played : ahead;
        if (tone === null) {
          continue;
        }
        context.beginPath();
        for (let index = Math.floor(start / slot); index * slot < start + visible; index += 1) {
          const at = index * slot;
          const level = at < head === behind ? levelBetween(track, at, at + slot) : null;
          if (level !== null) {
            const tall = Math.max(MIN_BAR_PX, level * band.half * 2 * height);
            context.roundRect(
              (at - start) * pixelsPerSecond,
              band.centre * height - tall / 2,
              BAR_PX,
              tall,
              BAR_RADIUS_PX,
            );
          }
        }
        context.fillStyle = tone.color;
        context.globalAlpha = tone.alpha;
        context.fill();
      }
      context.globalAlpha = 1;
    };
    const ink = token("--ink");
    if (beatTrack !== null) {
      drawTrack(
        beatTrack,
        BEAT_BAND,
        { color: ink, alpha: BEAT_PLAYED_ALPHA },
        { color: ink, alpha: BEAT_ALPHA },
      );
    }
    if (voiceTrack !== null) {
      drawTrack(
        voiceTrack,
        VOICE_BAND,
        { color: ink, alpha: 1 },
        live === null ? { color: token("--ink-faint"), alpha: AHEAD_ALPHA } : null,
      );
    }
    if (punch !== null) {
      drawPunch(context, {
        from: (punch.start_seconds - start) * pixelsPerSecond,
        to: (punch.end_seconds - start) * pixelsPerSecond,
        top: PUNCH_TOP * height,
        height,
        color: live === null ? ink : token("--rec"),
        text: token("--page"),
      });
    }
    context.fillStyle = live === null ? ink : token("--rec");
    context.fillRect(headX - PLAYHEAD_PX / 2, GRID_TOP * height, PLAYHEAD_PX, height);
  });

  useEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      draw();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(
    () =>
      subscribeLiveTake(() => {
        draw();
      }),
    [subscribeLiveTake],
  );

  const moving = live !== null || snapshot.status === "playing";
  useEffect(() => {
    draw();
    if (!moving) {
      return;
    }
    let handle = requestAnimationFrame(function frame() {
      draw();
      handle = requestAnimationFrame(frame);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [moving, snapshot, beat, voice, clock, live, punch, themeVersion, still]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-testid="stage-waveform"
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
