import type { Mix } from "@barz/shared";
import {
  clampPosition,
  isValidLoop,
  positionAt,
  type LoopRegion,
  type PlayingClock,
} from "@/shared/audio/transport-clock";
import { MixGraph, TrackChain } from "./graph";
import { BEAT_ID, liveMixParams } from "./live-params";
import { placementEnd, scheduleClip, trackPlacement, type ClipPlacement } from "./placement";
import { loadLiveProcessors } from "./worklets";

export interface DecodedAudio {
  readonly buffer: AudioBuffer;
  readonly loudnessDb: number | null;
}

export interface LiveTake extends DecodedAudio {
  readonly offsetMs: number;
}

export interface LiveSources {
  readonly beat: DecodedAudio | null;
  readonly takes: ReadonlyMap<string, LiveTake>;
  readonly bpm: number | null;
}

export interface LiveView {
  readonly solo: readonly string[];
  readonly master: boolean;
}

export type LiveEngineStatus = "idle" | "loading" | "ready" | "error";
export type LivePlayback = "playing" | "paused";

export interface LiveEngineSnapshot {
  readonly status: LiveEngineStatus;
  readonly playback: LivePlayback;
  readonly duration: number;
  readonly loop: LoopRegion | null;
  readonly error: Error | null;
}

interface Voice {
  readonly id: string;
  readonly buffer: AudioBuffer;
  readonly placement: ClipPlacement;
  readonly input: AudioNode;
}

interface PlayingSource {
  readonly source: AudioBufferSourceNode;
  readonly envelope: GainNode;
}

const START_LEAD_SECONDS = 0.05;
const LOOKAHEAD_SECONDS = 0.25;
const SCHEDULER_INTERVAL_MS = 50;
const CLIP_FADE_SECONDS = 0.005;
const STOP_FADE_SECONDS = 0.01;
const LOAD_FAILED = "Live mode couldn't load its audio processors. Reload the page to try again.";

function sameVoices(before: readonly Voice[], after: readonly Voice[]): boolean {
  return (
    before.length === after.length &&
    before.every((voice, index) => {
      const other = after[index];
      if (other === undefined) {
        return false;
      }
      return (
        voice.id === other.id &&
        voice.buffer === other.buffer &&
        voice.input === other.input &&
        voice.placement.startSeconds === other.placement.startSeconds &&
        voice.placement.bufferOffsetSeconds === other.placement.bufferOffsetSeconds &&
        voice.placement.durationSeconds === other.placement.durationSeconds
      );
    })
  );
}

// The live preview: every take runs through its own Web Audio chain and the song-level graph, so
// a knob change is heard at once. Knob changes set AudioParams in place; only a new or removed
// track (or a new take) changes the graph. The server render stays the export.
export class LiveEngine {
  private graph: MixGraph | null = null;
  private readonly chains = new Map<string, { chain: TrackChain; buffer: AudioBuffer }>();
  private voices: Voice[] = [];
  private readonly playing = new Set<PlayingSource>();
  private clock: PlayingClock | null = null;
  private rest = 0;
  private loop: LoopRegion | null = null;
  private nextIterationAt: number | null = null;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private latest: { mix: Mix; view: LiveView } | null = null;
  private sources: LiveSources | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: LiveEngineSnapshot = {
    status: "idle",
    playback: "paused",
    duration: 0,
    loop: null,
    error: null,
  };

  readonly context: BaseAudioContext;
  private readonly destination: AudioNode;

  constructor(context: BaseAudioContext, destination: AudioNode = context.destination) {
    this.context = context;
    this.destination = destination;
  }

  get analyser(): AnalyserNode | null {
    return this.graph?.analyser ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LiveEngineSnapshot => this.snapshot;

  // Builds the graph on first use (after the worklet module loads); later calls only reconcile.
  load = async (mix: Mix, sources: LiveSources, view: LiveView): Promise<void> => {
    this.latest = { mix, view };
    this.sources = sources;
    if (this.graph !== null) {
      this.reconcile();
      return;
    }
    this.generation += 1;
    const generation = this.generation;
    this.publish({ status: "loading", error: null });
    try {
      await loadLiveProcessors(this.context);
    } catch (error) {
      if (generation === this.generation) {
        this.publish({ status: "error", error: new Error(LOAD_FAILED, { cause: error }) });
      }
      return;
    }
    if (generation !== this.generation) {
      return;
    }
    this.graph ??= new MixGraph(this.context, this.destination);
    this.reconcile();
    this.publish({ status: "ready" });
  };

  update = (mix: Mix, view: LiveView): void => {
    this.latest = { mix, view };
    this.reconcile();
  };

  currentTime = (): number => {
    return this.clock === null ? this.rest : positionAt(this.context.currentTime, this.clock);
  };

  play = async (): Promise<void> => {
    if (this.clock !== null || this.graph === null) {
      return;
    }
    if (this.context instanceof AudioContext && this.context.state === "suspended") {
      await this.context.resume();
    }
    this.startFromRest();
  };

  pause = (): void => {
    if (this.clock === null) {
      return;
    }
    this.rest = this.currentTime();
    this.halt();
  };

  seek = (seconds: number): void => {
    const target = clampPosition(seconds, this.snapshot.duration);
    if (this.clock === null) {
      this.rest = target;
      return;
    }
    this.stopSources();
    this.start(target);
  };

  setLoop = (loop: LoopRegion | null): void => {
    this.loop = isValidLoop(loop) ? loop : null;
    this.publish({ loop: this.loop });
    this.restart();
  };

  dispose = (): void => {
    this.generation += 1;
    this.halt();
    for (const { chain } of this.chains.values()) {
      chain.dispose();
    }
    this.chains.clear();
    this.graph?.dispose();
    this.graph = null;
    this.voices = [];
    this.publish({ status: "idle", duration: 0 });
  };

  private reconcile(): void {
    const graph = this.graph;
    const latest = this.latest;
    const sources = this.sources;
    if (graph === null || latest === null || sources === null) {
      return;
    }
    const { mix, view } = latest;
    const takes = new Map(
      mix.tracks.flatMap((track) => {
        const take = sources.takes.get(track.take_id);
        return take === undefined || track.take_missing ? [] : [[track.id, take] as const];
      }),
    );
    for (const [id, entry] of this.chains) {
      if (takes.get(id)?.buffer !== entry.buffer) {
        entry.chain.dispose();
        this.chains.delete(id);
      }
    }
    for (const [id, take] of takes) {
      if (!this.chains.has(id)) {
        const chain = new TrackChain(this.context);
        chain.output.connect(graph.vocalBus);
        chain.key.connect(graph.duckKey);
        chain.reverbSend.connect(graph.reverbIn);
        chain.delaySend.connect(graph.delayIn);
        this.chains.set(id, { chain, buffer: take.buffer });
      }
    }

    const voices: Voice[] = [];
    if (sources.beat !== null) {
      const buffer = sources.beat.buffer;
      voices.push({
        id: BEAT_ID,
        buffer,
        placement: trackPlacement({
          offsetMs: 0,
          nudgeMs: 0,
          clip: null,
          bufferSeconds: buffer.duration,
        }),
        input: graph.beatInput,
      });
    }
    for (const track of mix.tracks) {
      const take = takes.get(track.id);
      const entry = this.chains.get(track.id);
      if (take !== undefined && entry !== undefined) {
        voices.push({
          id: track.id,
          buffer: take.buffer,
          placement: trackPlacement({
            offsetMs: take.offsetMs,
            nudgeMs: track.nudge_ms,
            clip: track.clip,
            bufferSeconds: take.buffer.duration,
          }),
          input: entry.chain.input,
        });
      }
    }

    const loudnessDb = new Map<string, number | null>([
      [BEAT_ID, sources.beat?.loudnessDb ?? null],
    ]);
    for (const [id, take] of takes) {
      loudnessDb.set(id, take.loudnessDb);
    }
    const params = liveMixParams(mix, {
      loudnessDb,
      bpm: sources.bpm,
      solo: new Set(view.solo),
      master: view.master,
    });
    graph.apply(params);
    for (const track of params.tracks) {
      this.chains.get(track.id)?.chain.apply(track);
    }

    const moved = !sameVoices(this.voices, voices);
    this.voices = voices;
    this.publish({
      duration: Math.max(0, ...voices.map((voice) => placementEnd(voice.placement))),
    });
    if (moved) {
      this.restart();
    }
  }

  private startFromRest(): void {
    if (this.clock === null && this.graph !== null) {
      this.start(this.rest >= this.snapshot.duration ? 0 : this.rest);
    }
  }

  private restart(): void {
    if (this.clock === null) {
      return;
    }
    const position = this.currentTime();
    this.stopSources();
    this.start(position);
  }

  private start(position: number): void {
    const when = this.context.currentTime + START_LEAD_SECONDS;
    const loop = this.loop !== null && position < this.loop.end ? this.loop : null;
    this.clock = { contextStart: when, positionAtStart: position, loop };
    this.scheduleSegment(position, when, loop?.end ?? Number.POSITIVE_INFINITY);
    this.nextIterationAt = loop === null ? null : when + (loop.end - position);
    this.scheduler ??= setInterval(this.tick, SCHEDULER_INTERVAL_MS);
    this.publish({ playback: "playing" });
  }

  private readonly tick = (): void => {
    const clock = this.clock;
    if (clock === null) {
      return;
    }
    const now = this.context.currentTime;
    const loop = clock.loop;
    if (loop !== null && this.nextIterationAt !== null) {
      while (this.nextIterationAt - now < LOOKAHEAD_SECONDS) {
        this.scheduleSegment(loop.start, this.nextIterationAt, loop.end);
        this.nextIterationAt += loop.end - loop.start;
      }
      return;
    }
    if (positionAt(now, clock) >= this.snapshot.duration) {
      this.rest = 0;
      this.halt();
    }
  };

  private scheduleSegment(from: number, when: number, until: number): void {
    for (const voice of this.voices) {
      const start = scheduleClip(voice.placement, from, when, until);
      if (start === null) {
        continue;
      }
      const source = new AudioBufferSourceNode(this.context, { buffer: voice.buffer });
      const envelope = new GainNode(this.context, { gain: 0 });
      source.connect(envelope).connect(voice.input);
      const end = start.when + start.duration;
      const fade = Math.min(CLIP_FADE_SECONDS, start.duration / 2);
      envelope.gain.setValueAtTime(0, start.when);
      envelope.gain.linearRampToValueAtTime(1, start.when + fade);
      envelope.gain.setValueAtTime(1, end - fade);
      envelope.gain.linearRampToValueAtTime(0, end);
      source.start(start.when, start.offset, start.duration);
      const playing = { source, envelope };
      this.playing.add(playing);
      source.onended = () => {
        envelope.disconnect();
        this.playing.delete(playing);
      };
    }
  }

  private stopSources(): void {
    const now = this.context.currentTime;
    for (const { source, envelope } of this.playing) {
      envelope.gain.cancelScheduledValues(now);
      envelope.gain.setValueAtTime(envelope.gain.value, now);
      envelope.gain.linearRampToValueAtTime(0, now + STOP_FADE_SECONDS);
      source.stop(now + STOP_FADE_SECONDS);
    }
  }

  private halt(): void {
    this.stopSources();
    this.clock = null;
    this.nextIterationAt = null;
    if (this.scheduler !== null) {
      clearInterval(this.scheduler);
      this.scheduler = null;
    }
    this.publish({ playback: "paused" });
  }

  private publish(patch: Partial<LiveEngineSnapshot>): void {
    const current = this.snapshot;
    const next = { ...current, ...patch };
    if (
      next.status === current.status &&
      next.playback === current.playback &&
      next.duration === current.duration &&
      next.loop === current.loop &&
      next.error === current.error
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function createLiveEngine(context: BaseAudioContext, destination?: AudioNode): LiveEngine {
  return new LiveEngine(context, destination);
}
