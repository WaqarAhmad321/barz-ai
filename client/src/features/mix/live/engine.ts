import type { Mix } from "@barz/shared";
import {
  catchUpStart,
  isValidLoop,
  positionAt,
  type PlayingClock,
} from "@/shared/audio/transport-clock";
import { LoudnessTap, matchGainDb, powerSumDb, type LoudnessMatch } from "./compare";
import { dbToGain } from "./dsp-math";
import { MixGraph, TrackChain, mixLatencySeconds } from "./graph";
import { BEAT_ID, liveMixParams, type LiveMixParams } from "./live-params";
import { scheduleClip, trackPlacement, type ClipPlacement } from "./placement";
import { loadLiveProcessors } from "./worklets";

export interface DecodedAudio {
  readonly buffer: AudioBuffer;
  readonly loudnessDb: number | null;
  readonly peak: number;
}

export interface LiveTake extends DecodedAudio {
  readonly offsetMs: number;
}

export interface LiveSources {
  readonly beat: DecodedAudio | null;
  readonly takes: ReadonlyMap<string, LiveTake>;
  readonly bpm: number | null;
}

// The transport as the engine sees it: a clock to follow, new on every start, seek and loop.
export interface FollowedTransport {
  readonly playingClock: () => PlayingClock | null;
  readonly subscribe: (listener: () => void) => () => void;
}

export type LiveEngineStatus = "idle" | "loading" | "ready" | "error";
// Original is the raw takes and the beat, untouched; mixed is the live mix.
export type LiveSide = "original" | "mixed";

export interface LiveEngineSnapshot {
  readonly status: LiveEngineStatus;
  readonly side: LiveSide;
  readonly matchLoudness: boolean;
  // What matching did to the original when it was last switched to.
  readonly matchDb: number;
  readonly matchCapped: boolean;
  readonly error: Error | null;
}

interface Voice {
  readonly id: string;
  readonly buffer: AudioBuffer;
  readonly placement: ClipPlacement;
  readonly input: AudioNode;
  readonly raw: AudioNode;
}

interface PlayingSource {
  readonly source: AudioBufferSourceNode;
  readonly release: GainNode;
}

interface Output {
  readonly graph: MixGraph;
  readonly mixed: GainNode;
  readonly rawBus: GainNode;
  readonly original: GainNode;
  readonly out: AnalyserNode;
  readonly mixedLoudness: LoudnessTap;
  readonly originalLoudness: LoudnessTap;
  readonly nodes: readonly AudioNode[];
}

export const MASTER_ID = "master";
const RESCHEDULE_LEAD_SECONDS = 0.02;
const LOOKAHEAD_SECONDS = 0.25;
const SCHEDULER_INTERVAL_MS = 50;
const CLIP_FADE_SECONDS = 0.005;
const STOP_FADE_SECONDS = 0.01;
const SIDE_FADE_CONSTANT_SECONDS = 0.005;
const MATCH_GLIDE_CONSTANT_SECONDS = 0.3;
const MATCH_READOUT_STEPS_PER_DB = 10;
const ANALYSER_FFT_SIZE = 4096;
const ANALYSER_SMOOTHING = 0.75;
const LOAD_FAILED = "Live sound couldn't load its audio processors. Reload the page to try again.";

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
        voice.raw === other.raw &&
        voice.placement.startSeconds === other.placement.startSeconds &&
        voice.placement.bufferOffsetSeconds === other.placement.bufferOffsetSeconds &&
        voice.placement.durationSeconds === other.placement.durationSeconds
      );
    })
  );
}

// The live mix: every take runs through its own Web Audio chain and the song-level graph, so a
// knob change is heard at once. The same sources also feed the original, untouched and delayed by
// the chain's latency, so switching sides is a crossfade at the same sample. It plays on the
// studio transport's clock; the server render stays the export.
export class LiveEngine {
  private output: Output | null = null;
  private readonly chains = new Map<
    string,
    { chain: TrackChain; raw: GainNode; buffer: AudioBuffer }
  >();
  private beatRaw: GainNode | null = null;
  private voices: Voice[] = [];
  private readonly playing = new Set<PlayingSource>();
  private clock: PlayingClock | null = null;
  private transport: FollowedTransport | null = null;
  private nextIterationAt: number | null = null;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private mix: Mix | null = null;
  private params: LiveMixParams | null = null;
  private sources: LiveSources | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: LiveEngineSnapshot = {
    status: "idle",
    side: "mixed",
    matchLoudness: true,
    matchDb: 0,
    matchCapped: false,
    error: null,
  };

  readonly context: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly latencySeconds: number;

  constructor(context: BaseAudioContext, destination: AudioNode = context.destination) {
    this.context = context;
    this.destination = destination;
    this.latencySeconds = mixLatencySeconds(context.sampleRate);
  }

  get analyser(): AnalyserNode | null {
    return this.output?.out ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LiveEngineSnapshot => this.snapshot;

  // Builds the graph on first use (after the worklet module loads); later calls only reconcile.
  load = async (mix: Mix, sources: LiveSources): Promise<void> => {
    this.mix = mix;
    this.sources = sources;
    if (this.output !== null) {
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
    this.output = this.buildOutput();
    this.reconcile();
    this.publish({ status: "ready" });
    this.followClock();
  };

  // A control moved: new targets on the running graph, nothing restarts.
  update = (mix: Mix): void => {
    this.mix = mix;
    this.reconcile();
  };

  follow = (transport: FollowedTransport): (() => void) => {
    this.transport = transport;
    const unsubscribe = transport.subscribe(this.followClock);
    this.followClock();
    return () => {
      unsubscribe();
      this.transport = null;
      this.followClock();
    };
  };

  setSide = (side: LiveSide): void => {
    const match = this.match();
    this.publish({
      side,
      matchDb: Math.round(match.db * MATCH_READOUT_STEPS_PER_DB) / MATCH_READOUT_STEPS_PER_DB,
      matchCapped: match.capped,
    });
    this.applySide(SIDE_FADE_CONSTANT_SECONDS);
  };

  setMatchLoudness = (matchLoudness: boolean): void => {
    this.publish({ matchLoudness });
    this.setSide(this.snapshot.side);
  };

  // What a meter listens to: a track, the beat or the whole output, on the side being heard.
  meterNode = (id: string): AudioNode | null => {
    const output = this.output;
    if (output === null) {
      return null;
    }
    if (id === MASTER_ID) {
      return output.out;
    }
    const original = this.snapshot.side === "original";
    if (id === BEAT_ID) {
      return original ? this.beatRaw : output.graph.beatMeter;
    }
    const entry = this.chains.get(id);
    return (original ? entry?.raw : entry?.chain.meter) ?? null;
  };

  dispose = (): void => {
    this.generation += 1;
    this.stopFollowing();
    for (const { chain, raw } of this.chains.values()) {
      chain.dispose();
      raw.disconnect();
    }
    this.chains.clear();
    this.beatRaw?.disconnect();
    this.beatRaw = null;
    const output = this.output;
    if (output !== null) {
      output.graph.dispose();
      output.mixedLoudness.dispose();
      output.originalLoudness.dispose();
      for (const node of output.nodes) {
        node.disconnect();
      }
    }
    this.output = null;
    this.voices = [];
    this.publish({ status: "idle" });
  };

  private buildOutput(): Output {
    const context = this.context;
    const original = new GainNode(context, { gain: 0 });
    const mixed = new GainNode(context, { gain: 0 });
    const out = new AnalyserNode(context, {
      fftSize: ANALYSER_FFT_SIZE,
      smoothingTimeConstant: ANALYSER_SMOOTHING,
    });
    const mixBus = new GainNode(context);
    const rawBus = new GainNode(context);
    const align = new DelayNode(context, {
      delayTime: this.latencySeconds,
      maxDelayTime: this.latencySeconds * 2,
    });
    mixBus.connect(mixed).connect(out);
    rawBus.connect(align).connect(original).connect(out);
    out.connect(this.destination);
    this.beatRaw = new GainNode(context, { gain: 0 });
    this.beatRaw.connect(rawBus);
    return {
      graph: new MixGraph(context, mixBus),
      mixed,
      rawBus,
      original,
      out,
      mixedLoudness: new LoudnessTap(mixBus),
      originalLoudness: new LoudnessTap(align),
      nodes: [mixBus, mixed, rawBus, align, original, out],
    };
  }

  // How far the original moves to sit at the mix's loudness. Only the original moves, so a fader
  // is always heard for what it does; it never goes past the level where its peaks would clip.
  private match(): LoudnessMatch {
    const output = this.output;
    const params = this.params;
    const sources = this.sources;
    const mix = this.mix;
    if (!this.snapshot.matchLoudness || output === null || params === null) {
      return { db: 0, capped: false };
    }
    const heard = mix === null || sources === null ? [] : this.heardSources(mix, sources, params);
    const mixedDb = output.mixedLoudness.loudnessDb();
    const originalDb = output.originalLoudness.loudnessDb();
    const measured = mixedDb !== null && originalDb !== null;
    return matchGainDb({
      originalDb: measured ? originalDb : powerSumDb(heard.map((source) => source.originalDb)),
      mixedDb: measured ? mixedDb : powerSumDb(heard.map((source) => source.mixedDb)),
      peak: measured
        ? output.originalLoudness.peak
        : heard.reduce((sum, source) => sum + source.peak, 0),
    });
  }

  private heardSources(mix: Mix, sources: LiveSources, params: LiveMixParams) {
    const tracks = params.tracks.flatMap((track) => {
      const takeId = mix.tracks.find((item) => item.id === track.id)?.take_id;
      const take = takeId === undefined ? undefined : sources.takes.get(takeId);
      return take === undefined || !track.audible
        ? []
        : [{ source: take, gainDb: track.inputGainDb + track.faderDb }];
    });
    const beat =
      sources.beat === null || !params.beat.audible
        ? []
        : [{ source: sources.beat, gainDb: params.beat.gainDb }];
    return [...tracks, ...beat].map(({ source, gainDb }) => ({
      originalDb: source.loudnessDb,
      mixedDb: source.loudnessDb === null ? null : source.loudnessDb + gainDb,
      peak: source.peak,
    }));
  }

  private applySide(timeConstant: number): void {
    const output = this.output;
    if (output === null) {
      return;
    }
    const now = this.context.currentTime;
    const original = this.snapshot.side === "original";
    output.mixed.gain.setTargetAtTime(original ? 0 : 1, now, SIDE_FADE_CONSTANT_SECONDS);
    output.original.gain.setTargetAtTime(
      original ? dbToGain(this.match().db) : 0,
      now,
      timeConstant,
    );
  }

  private reconcile(): void {
    const output = this.output;
    const mix = this.mix;
    const sources = this.sources;
    if (output === null || mix === null || sources === null) {
      return;
    }
    const { graph } = output;
    const takes = new Map(
      mix.tracks.flatMap((track) => {
        const take = sources.takes.get(track.take_id);
        return take === undefined || track.take_missing ? [] : [[track.id, take] as const];
      }),
    );
    for (const [id, entry] of this.chains) {
      if (takes.get(id)?.buffer !== entry.buffer) {
        entry.chain.dispose();
        entry.raw.disconnect();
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
        const raw = new GainNode(this.context, { gain: 0 });
        raw.connect(output.rawBus);
        this.chains.set(id, { chain, raw, buffer: take.buffer });
      }
    }

    const voices: Voice[] = [];
    if (sources.beat !== null && this.beatRaw !== null) {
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
        raw: this.beatRaw,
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
          raw: entry.raw,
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
      solo: new Set(),
      master: true,
    });
    this.params = params;
    graph.apply(params);
    const now = this.context.currentTime;
    this.beatRaw?.gain.setTargetAtTime(
      params.beat.audible ? 1 : 0,
      now,
      SIDE_FADE_CONSTANT_SECONDS,
    );
    for (const track of params.tracks) {
      const entry = this.chains.get(track.id);
      entry?.chain.apply(track);
      entry?.raw.gain.setTargetAtTime(track.audible ? 1 : 0, now, SIDE_FADE_CONSTANT_SECONDS);
    }
    this.applySide(MATCH_GLIDE_CONSTANT_SECONDS);

    const moved = !sameVoices(this.voices, voices);
    this.voices = voices;
    if (moved && this.clock !== null) {
      this.schedule(this.clock);
    }
  }

  private readonly followClock = (): void => {
    if (this.output === null) {
      return;
    }
    const clock = this.transport?.playingClock() ?? null;
    if (clock === this.clock) {
      return;
    }
    if (clock === null) {
      this.stopFollowing();
      return;
    }
    this.clock = clock;
    this.applySide(SIDE_FADE_CONSTANT_SECONDS);
    this.schedule(clock);
    this.scheduler ??= setInterval(this.tick, SCHEDULER_INTERVAL_MS);
  };

  private stopFollowing(): void {
    this.stopSources(this.context.currentTime);
    this.clock = null;
    this.nextIterationAt = null;
    if (this.scheduler !== null) {
      clearInterval(this.scheduler);
      this.scheduler = null;
    }
  }

  // Puts every voice on the transport's clock from its start, or from now when that has passed.
  private schedule(clock: PlayingClock): void {
    const when = Math.max(
      clock.contextStart,
      this.context.currentTime + this.latencySeconds + RESCHEDULE_LEAD_SECONDS,
    );
    const position = positionAt(when, clock);
    const loop = isValidLoop(clock.loop) && position < clock.loop.end ? clock.loop : null;
    this.stopSources(when - this.latencySeconds);
    this.scheduleSegment(position, when, loop?.end ?? Number.POSITIVE_INFINITY);
    this.nextIterationAt = loop === null ? null : when + (loop.end - position);
  }

  private readonly tick = (): void => {
    const clock = this.clock;
    if (clock === null) {
      return;
    }
    this.output?.mixedLoudness.measure();
    this.output?.originalLoudness.measure();
    if (this.snapshot.side === "original") {
      this.applySide(MATCH_GLIDE_CONSTANT_SECONDS);
    }
    const loop = clock.loop;
    if (loop === null || this.nextIterationAt === null) {
      return;
    }
    while (this.nextIterationAt - this.context.currentTime < LOOKAHEAD_SECONDS) {
      this.scheduleSegment(loop.start, this.nextIterationAt, loop.end);
      this.nextIterationAt += loop.end - loop.start;
    }
  };

  // `when` is heard time: sources start early by the graph's latency, so the output lands on it.
  private scheduleSegment(from: number, when: number, until: number): void {
    for (const voice of this.voices) {
      const planned = scheduleClip(voice.placement, from, when - this.latencySeconds, until);
      const start = planned === null ? null : catchUpStart(planned, this.context.currentTime);
      if (start === null) {
        continue;
      }
      const source = new AudioBufferSourceNode(this.context, { buffer: voice.buffer });
      const envelope = new GainNode(this.context, { gain: 0 });
      const release = new GainNode(this.context);
      source.connect(envelope).connect(release).connect(voice.input);
      release.connect(voice.raw);
      const end = start.when + start.duration;
      const fade = Math.min(CLIP_FADE_SECONDS, start.duration / 2);
      envelope.gain.setValueAtTime(0, start.when);
      envelope.gain.linearRampToValueAtTime(1, start.when + fade);
      envelope.gain.setValueAtTime(1, end - fade);
      envelope.gain.linearRampToValueAtTime(0, end);
      source.start(start.when, start.offset, start.duration);
      const playing = { source, release };
      this.playing.add(playing);
      source.onended = () => {
        release.disconnect();
        this.playing.delete(playing);
      };
    }
  }

  private stopSources(at: number): void {
    for (const playing of this.playing) {
      const { source, release } = playing;
      release.gain.setValueAtTime(1, at);
      release.gain.linearRampToValueAtTime(0, at + STOP_FADE_SECONDS);
      source.stop(at + STOP_FADE_SECONDS);
      this.playing.delete(playing);
    }
  }

  private publish(patch: Partial<LiveEngineSnapshot>): void {
    const current = this.snapshot;
    const next = { ...current, ...patch };
    if (
      next.status === current.status &&
      next.side === current.side &&
      next.matchLoudness === current.matchLoudness &&
      next.matchDb === current.matchDb &&
      next.matchCapped === current.matchCapped &&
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
