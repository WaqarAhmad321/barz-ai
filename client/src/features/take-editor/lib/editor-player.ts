import { resumeAudioContext } from "@/shared/audio/audio-context";
import {
  catchUpStart,
  firstLoopWrapAt,
  positionAt,
  scheduleSource,
  type LoopRegion,
  type PlayingClock,
} from "@/shared/audio/transport-clock";
import type { Segment } from "./bounce-plan";
import { EDIT_SAMPLE_RATE, scheduleSegments, type ScheduledNode } from "./schedule";

const START_LEAD_SECONDS = 0.05;
const LOOKAHEAD_SECONDS = 0.3;
const SCHEDULER_INTERVAL_MS = 50;
const SWAP_SECONDS = 0.01;

export type PlayerLane = "beat" | "vocal";

export interface PlayerSnapshot {
  readonly playing: boolean;
  readonly loop: LoopRegion | null;
}

// One pass over the timeline: the whole play, or one round of the loop.
interface Pass {
  readonly from: number;
  readonly until: number;
  readonly when: number;
}

// Plays the beat under the current edit. An edit made while playing swaps only the vocal, from
// the sample being heard, so the beat never stutters. Positions are seconds of beat time and can
// be negative.
export class EditorPlayer {
  private beat: AudioBuffer | null = null;
  private vocal: AudioBuffer | null = null;
  private segments: readonly Segment[] = [];
  private range = { start: 0, end: 0 };
  private levels: Record<PlayerLane, number> = { beat: 0.8, vocal: 1 };
  private outputs: Record<PlayerLane, GainNode> | null = null;
  private take: GainNode | null = null;
  private clock: PlayingClock | null = null;
  private passes: Pass[] = [];
  private nextWrapAt: number | null = null;
  private beatNodes: ScheduledNode[] = [];
  private vocalNodes: ScheduledNode[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private context: AudioContext | null = null;
  private restingPosition = 0;
  private returnPosition = 0;
  private loop: LoopRegion | null = null;
  private wanted = false;
  private snapshot: PlayerSnapshot = { playing: false, loop: null };
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  setAudio(vocal: AudioBuffer, beat: AudioBuffer | null): void {
    this.vocal = vocal;
    this.beat = beat;
  }

  setRange(start: number, end: number): void {
    this.range = { start, end };
  }

  setLevel(lane: PlayerLane, level: number): void {
    this.levels[lane] = level;
    if (this.outputs !== null && this.context !== null) {
      this.outputs[lane].gain.setTargetAtTime(level, this.context.currentTime, SWAP_SECONDS);
    }
  }

  setSegments(segments: readonly Segment[]): void {
    this.segments = segments;
    const context = this.context;
    if (context === null || this.clock === null || this.outputs === null) {
      return;
    }
    const swapAt = context.currentTime + SWAP_SECONDS;
    const old = this.take;
    old?.gain.setValueAtTime(1, context.currentTime);
    old?.gain.linearRampToValueAtTime(0, swapAt);
    for (const { node } of this.vocalNodes) {
      node.stop(swapAt);
    }
    this.vocalNodes = [];
    this.take = this.freshTake(context, this.outputs.vocal, context.currentTime);
    for (const pass of this.passes) {
      const late = Math.max(0, context.currentTime - pass.when);
      this.scheduleVocal(context, {
        from: pass.from + late,
        until: pass.until,
        when: pass.when + late,
      });
    }
  }

  position(): number {
    if (this.clock === null || this.context === null) {
      return this.restingPosition;
    }
    return Math.min(this.range.end, positionAt(this.context.currentTime, this.clock));
  }

  async play(): Promise<void> {
    this.wanted = true;
    this.context = await resumeAudioContext();
    if (this.waitingToStart()) {
      const resting = this.restingPosition;
      const loop = this.loop;
      const outside = loop !== null && (resting < loop.start || resting >= loop.end);
      const from = outside ? loop.start : resting >= this.range.end ? this.range.start : resting;
      this.returnPosition = from;
      this.startAt(from);
      this.publish();
    }
  }

  // Paused or already playing by the time the browser let the audio start.
  private waitingToStart(): boolean {
    return this.wanted && this.clock === null;
  }

  pause(): void {
    this.wanted = false;
    this.restingPosition = this.position();
    this.halt();
    this.publish();
  }

  stop(): void {
    this.wanted = false;
    this.halt();
    this.restingPosition = this.returnPosition;
    this.publish();
  }

  seek(seconds: number): void {
    const target = Math.min(Math.max(seconds, this.range.start), this.range.end);
    this.restingPosition = target;
    this.returnPosition = target;
    if (this.clock !== null) {
      this.halt();
      this.startAt(target);
    }
    this.publish();
  }

  setLoop(loop: LoopRegion | null): void {
    const position = this.position();
    this.loop = loop;
    if (this.clock !== null) {
      this.halt();
      this.startAt(
        loop !== null && (position < loop.start || position >= loop.end) ? loop.start : position,
      );
    }
    this.publish();
  }

  dispose(): void {
    this.wanted = false;
    this.halt();
    this.outputs?.beat.disconnect();
    this.outputs?.vocal.disconnect();
    this.outputs = null;
    this.publish();
  }

  private freshTake(context: AudioContext, output: AudioNode, at: number): GainNode {
    const node = context.createGain();
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(1, at + SWAP_SECONDS);
    node.connect(output);
    return node;
  }

  private startAt(position: number): void {
    const context = this.context;
    if (context === null) {
      return;
    }
    if (this.outputs === null) {
      const beat = context.createGain();
      const vocal = context.createGain();
      beat.gain.value = this.levels.beat;
      vocal.gain.value = this.levels.vocal;
      beat.connect(context.destination);
      vocal.connect(context.destination);
      this.outputs = { beat, vocal };
    }
    const when = context.currentTime + START_LEAD_SECONDS;
    this.take = context.createGain();
    this.take.connect(this.outputs.vocal);
    this.clock = { contextStart: when, positionAtStart: position, loop: this.loop };
    this.nextWrapAt = firstLoopWrapAt(this.clock);
    const until = this.nextWrapAt === null || this.loop === null ? this.range.end : this.loop.end;
    this.schedulePass(context, { from: position, until, when });
    this.timer = setInterval(() => {
      this.tick();
    }, SCHEDULER_INTERVAL_MS);
  }

  private tick(): void {
    const context = this.context;
    if (context === null || this.clock === null) {
      return;
    }
    const now = context.currentTime;
    const loop = this.loop;
    this.passes = this.passes.filter((pass) => pass.when + pass.until - pass.from > now);
    this.vocalNodes = this.vocalNodes.filter(({ ends_at }) => ends_at > now);
    this.beatNodes = this.beatNodes.filter(({ ends_at }) => ends_at > now);
    if (this.nextWrapAt !== null && loop !== null) {
      while (now + LOOKAHEAD_SECONDS >= this.nextWrapAt) {
        this.schedulePass(context, { from: loop.start, until: loop.end, when: this.nextWrapAt });
        this.nextWrapAt += loop.end - loop.start;
      }
      return;
    }
    if (positionAt(now, this.clock) >= this.range.end) {
      this.stop();
    }
  }

  private schedulePass(context: AudioContext, pass: Pass): void {
    this.passes.push(pass);
    this.scheduleVocal(context, pass);
    if (this.beat === null || this.outputs === null) {
      return;
    }
    const planned = scheduleSource(
      { offset_seconds: 0, duration_seconds: this.beat.duration },
      pass.from,
      pass.when,
      pass.until,
    );
    const start = planned === null ? null : catchUpStart(planned, context.currentTime);
    if (start !== null) {
      const node = context.createBufferSource();
      node.buffer = this.beat;
      node.connect(this.outputs.beat);
      node.start(start.when, start.offset, start.duration);
      this.beatNodes.push({ node, ends_at: start.when + start.duration });
    }
  }

  private scheduleVocal(context: AudioContext, pass: Pass): void {
    if (this.vocal === null || this.take === null) {
      return;
    }
    this.vocalNodes.push(
      ...scheduleSegments(context, this.take, this.vocal, this.segments, {
        from: Math.round(pass.from * EDIT_SAMPLE_RATE),
        until: Math.round(pass.until * EDIT_SAMPLE_RATE),
        when: pass.when,
      }),
    );
  }

  private halt(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const { node } of [...this.beatNodes, ...this.vocalNodes]) {
      node.stop();
      node.disconnect();
    }
    this.beatNodes = [];
    this.vocalNodes = [];
    this.passes = [];
    this.take?.disconnect();
    this.take = null;
    this.clock = null;
    this.nextWrapAt = null;
  }

  private publish(): void {
    this.snapshot = { playing: this.clock !== null, loop: this.loop };
    for (const listener of this.listeners) {
      listener();
    }
  }
}
