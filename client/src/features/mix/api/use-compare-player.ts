import { useEffect, useRef, useState } from "react";
import type { Render } from "@barz/shared";
import { fileUrl } from "@/shared/api/files";
import { getAudioContext, resumeAudioContext } from "@/shared/audio/audio-context";
import { dbToGain, levelMatchGainDb, playedLoudness, type LevelMatch } from "../lib/level-match";

const CROSSFADE_S = 0.02;
const DRIFT_S = 0.015;
const DRIFT_CHECK_MS = 250;
const SPECTRUM_FFT_SIZE = 4096;

export type Side = "a" | "b";

interface Channel {
  readonly element: HTMLAudioElement;
  readonly gain: GainNode;
}

function playable(render: Render | null): string | null {
  const file = render?.files.listen ?? render?.files.audio ?? null;
  return render?.status === "ready" && file !== null ? fileUrl(file) : null;
}

function channel(output: AudioNode): Channel {
  const context = getAudioContext();
  const element = new Audio();
  element.preload = "auto";
  const gain = context.createGain();
  gain.gain.value = 0;
  context.createMediaElementSource(element).connect(gain);
  gain.connect(output);
  return { element, gain };
}

// Plays the before and after renders together and lets the artist switch between them with a
// 20 ms crossfade, at matched loudness unless turned off. The browser only plays files.
export function useComparePlayer(a: Render | null, b: Render | null) {
  const channels = useRef<Record<Side, Channel> | null>(null);
  // Where a seek made before the first play starts playback.
  const startAt = useRef(0);
  const [side, setSide] = useState<Side>("b");
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [matchLoudness, setMatchLoudness] = useState(true);
  const [position, setPosition] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const urlA = playable(a);
  const urlB = playable(b);
  const match: LevelMatch =
    a === null || b === null
      ? { a_db: 0, b_db: 0, matched: false }
      : levelMatchGainDb(playedLoudness(a), playedLoudness(b));

  function ensure(): Record<Side, Channel> {
    if (channels.current === null) {
      const context = getAudioContext();
      const tap = context.createAnalyser();
      tap.fftSize = SPECTRUM_FFT_SIZE;
      tap.connect(context.destination);
      channels.current = { a: channel(tap), b: channel(tap) };
      setAnalyser(tap);
    }
    return channels.current;
  }

  function levelOf(which: Side): number {
    if (!matchLoudness) return 1;
    return dbToGain(which === "a" ? match.a_db : match.b_db);
  }

  function applyGains(active: Side): void {
    const current = channels.current;
    if (current === null) return;
    const now = getAudioContext().currentTime;
    for (const which of ["a", "b"] as const) {
      const target = which === active ? levelOf(which) : 0;
      const gain = current[which].gain.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(target, now + CROSSFADE_S);
    }
  }

  // New renders swap in at the current playhead.
  useEffect(() => {
    const current = channels.current;
    if (current === null) return;
    for (const which of ["a", "b"] as const) {
      const url = which === "a" ? urlA : urlB;
      const element = current[which].element;
      if (url !== null && element.src !== new URL(url, window.location.href).href) {
        const at = element.currentTime;
        element.src = url;
        element.currentTime = at;
        if (playing) void element.play();
      }
    }
  }, [urlA, urlB, playing]);

  useEffect(() => {
    const current = channels.current;
    if (current === null) return;
    current.a.element.loop = loop;
    current.b.element.loop = loop;
  }, [loop]);

  // Keeps the hidden side within 15 ms of the one being heard.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const current = channels.current;
      if (current === null) return;
      const heard = current[side].element;
      const hidden = current[side === "a" ? "b" : "a"].element;
      setPosition(heard.currentTime);
      if (Math.abs(heard.currentTime - hidden.currentTime) > DRIFT_S) {
        hidden.currentTime = heard.currentTime;
      }
    }, DRIFT_CHECK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [playing, side]);

  useEffect(
    () => () => {
      const current = channels.current;
      if (current === null) return;
      for (const which of ["a", "b"] as const) {
        current[which].element.pause();
        current[which].element.removeAttribute("src");
        current[which].gain.disconnect();
      }
    },
    [],
  );

  const ready = urlA !== null && urlB !== null;

  return {
    ready,
    side,
    playing,
    analyser,
    loop,
    position,
    match,
    matchLoudness,
    setLoop,
    setMatchLoudness: (on: boolean) => {
      setMatchLoudness(on);
      applyGains(side);
    },
    toggle: () => {
      const next: Side = side === "a" ? "b" : "a";
      setSide(next);
      applyGains(next);
    },
    choose: (next: Side) => {
      setSide(next);
      applyGains(next);
    },
    async play() {
      if (!ready) return;
      await resumeAudioContext();
      const current = ensure();
      const fresh = current[side].element.src === "";
      for (const which of ["a", "b"] as const) {
        if (current[which].element.src === "") {
          current[which].element.src = which === "a" ? urlA : urlB;
        }
        current[which].element.loop = loop;
      }
      const start = fresh ? startAt.current : current[side].element.currentTime;
      current.a.element.currentTime = start;
      current.b.element.currentTime = start;
      applyGains(side);
      await Promise.all([current.a.element.play(), current.b.element.play()]);
      setPlaying(true);
    },
    seek(seconds: number) {
      startAt.current = seconds;
      setPosition(seconds);
      const current = channels.current;
      if (current === null || current.a.element.src === "") return;
      current.a.element.currentTime = seconds;
      current.b.element.currentTime = seconds;
    },
    pause() {
      const current = channels.current;
      if (current === null) return;
      current.a.element.pause();
      current.b.element.pause();
      setPlaying(false);
    },
  };
}
