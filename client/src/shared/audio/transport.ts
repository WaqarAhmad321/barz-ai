import {
  catchUpStart,
  clampPosition,
  contextTimeAt,
  firstLoopWrapAt,
  isValidLoop,
  positionAt,
  scheduleSource,
  timelineDuration,
  timelineStart,
  type LoopRegion,
  type PlayingClock,
  type SourcePlacement,
} from "./transport-clock";

export interface PlayableBuffer {
  readonly duration: number;
}

export interface AudioNodeLike<Node> {
  connect(destination: Node): unknown;
  disconnect(): void;
}

export interface GainNodeLike<Node> extends AudioNodeLike<Node> {
  readonly gain: { value: number };
}

export interface BufferSourceNodeLike<Buffer, Node> extends EventTarget, AudioNodeLike<Node> {
  buffer: Buffer | null;
  start(when: number, offset: number, duration: number): void;
  stop(): void;
}

export interface AudioGraph<Buffer extends PlayableBuffer, Node extends AudioNodeLike<Node>> {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: Node;
  resume(): Promise<void>;
  createGain(): Node & GainNodeLike<Node>;
  createBufferSource(): Node & BufferSourceNodeLike<Buffer, Node>;
}

export interface TransportSource<Buffer extends PlayableBuffer = AudioBuffer> {
  readonly id: string;
  readonly buffer: Buffer;
  readonly offset_seconds: number;
  readonly gain: number;
  readonly muted: boolean;
}

export type TransportStatus = "stopped" | "playing" | "paused";

export interface TransportSnapshot {
  readonly status: TransportStatus;
  readonly loop: LoopRegion | null;
  readonly duration: number;
  readonly sourceIds: readonly string[];
}

const START_LEAD_SECONDS = 0.05;
const LOOKAHEAD_SECONDS = 0.25;
const SCHEDULER_INTERVAL_MS = 50;

interface SourceChannel<Buffer extends PlayableBuffer, Node extends AudioNodeLike<Node>> {
  source: TransportSource<Buffer>;
  gainNode: (Node & GainNodeLike<Node>) | null;
  playing: BufferSourceNodeLike<Buffer, Node>[];
}

export class Transport<
  Buffer extends PlayableBuffer = AudioBuffer,
  Node extends AudioNodeLike<Node> = AudioNode,
> {
  private readonly channels = new Map<string, SourceChannel<Buffer, Node>>();
  private readonly listeners = new Set<() => void>();
  private master: (Node & GainNodeLike<Node>) | null = null;
  private clock: PlayingClock | null = null;
  private restingPosition = 0;
  private returnPosition = 0;
  private loop: LoopRegion | null = null;
  private status: TransportStatus = "stopped";
  private nextIterationAt: number | null = null;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private pendingPlay: Promise<void> | null = null;
  private playWanted = false;
  private snapshot: TransportSnapshot = {
    status: "stopped",
    loop: null,
    duration: 0,
    sourceIds: [],
  };

  private readonly getContext: () => AudioGraph<Buffer, Node>;

  constructor(getContext: () => AudioGraph<Buffer, Node>) {
    this.getContext = getContext;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TransportSnapshot => this.snapshot;

  get duration(): number {
    return timelineDuration(this.placements());
  }

  get start(): number {
    return timelineStart(this.placements());
  }

  setSource(source: TransportSource<Buffer>): void {
    const existing = this.channels.get(source.id);
    if (existing === undefined) {
      this.channels.set(source.id, { source, gainNode: null, playing: [] });
    } else {
      existing.source = source;
    }
    this.applyGain(source.id);
    this.restartIfPlaying();
    this.publish();
  }

  removeSource(id: string): void {
    const channel = this.channels.get(id);
    if (channel === undefined) {
      return;
    }
    this.stopNodes(channel);
    channel.gainNode?.disconnect();
    this.channels.delete(id);
    this.publish();
  }

  setGain(id: string, gain: number): void {
    const channel = this.channels.get(id);
    if (channel !== undefined) {
      channel.source = { ...channel.source, gain };
      this.applyGain(id);
    }
  }

  setMuted(id: string, muted: boolean): void {
    const channel = this.channels.get(id);
    if (channel !== undefined) {
      channel.source = { ...channel.source, muted };
      this.applyGain(id);
    }
  }

  // The source's post-fader output (its gain node), for a meter to listen to; null for an unknown
  // source.
  output(id: string): Node | null {
    const channel = this.channels.get(id);
    return channel === undefined ? null : this.gainFor(channel);
  }

  masterOutput(): Node {
    return this.masterNode();
  }

  position(): number {
    if (this.clock === null) {
      return this.restingPosition;
    }
    return clampPosition(
      positionAt(this.getContext().currentTime, this.clock),
      this.duration,
      this.start,
    );
  }

  // The clock this playback runs on, for a player that follows the transport sample for sample;
  // every start, seek and loop change makes a new one.
  playingClock(): PlayingClock | null {
    return this.clock;
  }

  contextTimeAt(transportSeconds: number): number | null {
    return this.clock === null ? null : contextTimeAt(transportSeconds, this.clock);
  }

  transportTimeAt(contextTime: number): number | null {
    return this.clock === null ? null : positionAt(contextTime, this.clock);
  }

  play(): Promise<void> {
    if (this.status === "playing") {
      return Promise.resolve();
    }
    const context = this.getContext();
    if (context.state !== "suspended") {
      this.startFromRest();
      return Promise.resolve();
    }
    this.playWanted = true;
    this.pendingPlay ??= this.resumeThenStart(context);
    return this.pendingPlay;
  }

  // Plays from one place to the end of the timeline: a loop left on would cut it short.
  playFrom(seconds: number): Promise<void> {
    this.loop = null;
    this.seek(seconds);
    return this.play();
  }

  // Starts at an exact audio-context time, for a recording whose capture and count-in are
  // scheduled on the same clock; the context must already be running.
  playAt(contextTime: number, position: number): void {
    this.playWanted = false;
    this.halt();
    const from = clampPosition(position, this.duration, this.start);
    this.returnPosition = from;
    this.status = "playing";
    this.startAt(from, contextTime);
    this.publish();
  }

  pause(): void {
    this.playWanted = false;
    if (this.status !== "playing") {
      return;
    }
    this.restingPosition = this.position();
    this.halt();
    this.status = "paused";
    this.publish();
  }

  stop(): void {
    this.playWanted = false;
    this.halt();
    this.restingPosition = this.returnPosition;
    this.status = "stopped";
    this.publish();
  }

  seek(seconds: number): void {
    // The studio decodes its beat on the first play, so a seek before any source is loaded
    // keeps its place for that play instead of clamping to an empty timeline.
    const target =
      this.channels.size === 0
        ? Math.max(0, seconds)
        : clampPosition(seconds, this.duration, this.start);
    if (this.status === "playing") {
      this.halt();
      this.returnPosition = target;
      this.startAt(target);
      this.publish();
      return;
    }
    this.restingPosition = target;
    this.returnPosition = target;
    this.publish();
  }

  setLoop(region: LoopRegion | null): void {
    this.loop = isValidLoop(region) ? region : null;
    this.restartIfPlaying();
    this.publish();
  }

  dispose(): void {
    this.playWanted = false;
    this.halt();
    for (const channel of this.channels.values()) {
      channel.gainNode?.disconnect();
    }
    this.channels.clear();
    this.master?.disconnect();
    this.master = null;
    this.listeners.clear();
  }

  private async resumeThenStart(context: AudioGraph<Buffer, Node>): Promise<void> {
    try {
      await context.resume();
    } finally {
      this.pendingPlay = null;
    }
    if (this.playWanted && this.status !== "playing") {
      this.startFromRest();
    }
  }

  private startFromRest(): void {
    this.playWanted = false;
    const from = this.restingPosition >= this.duration ? 0 : this.restingPosition;
    this.returnPosition = from;
    this.status = "playing";
    this.startAt(from);
    this.publish();
  }

  private restartIfPlaying(): void {
    if (this.status !== "playing") {
      return;
    }
    const position = this.position();
    this.halt();
    this.startAt(position);
  }

  private startAt(
    position: number,
    when: number = this.getContext().currentTime + START_LEAD_SECONDS,
  ): void {
    this.clock = { contextStart: when, positionAtStart: position, loop: this.loop };
    const loop = this.loop;
    const wrapAt = firstLoopWrapAt(this.clock);
    this.scheduleAll(position, when, wrapAt === null || loop === null ? undefined : loop.end);
    this.nextIterationAt = wrapAt;
    if (this.scheduler !== null) {
      clearInterval(this.scheduler);
    }
    this.scheduler = setInterval(() => {
      this.tick();
    }, SCHEDULER_INTERVAL_MS);
    this.tick();
  }

  private tick(): void {
    const now = this.getContext().currentTime;
    const loop = this.loop;
    if (this.nextIterationAt !== null && loop !== null) {
      let iterationAt = this.nextIterationAt;
      while (now + LOOKAHEAD_SECONDS >= iterationAt) {
        this.scheduleAll(loop.start, iterationAt, loop.end);
        iterationAt += loop.end - loop.start;
      }
      this.nextIterationAt = iterationAt;
      return;
    }
    if (this.clock !== null && positionAt(now, this.clock) >= this.duration) {
      this.finish();
    }
  }

  // Played to the end: the next play starts over, not from where the last seek was.
  private finish(): void {
    this.returnPosition = 0;
    this.stop();
  }

  private placements(): SourcePlacement[] {
    return [...this.channels.values()].map(({ source }) => ({
      offset_seconds: source.offset_seconds,
      duration_seconds: source.buffer.duration,
    }));
  }

  private scheduleAll(fromPosition: number, when: number, untilPosition?: number): void {
    const context = this.getContext();
    for (const channel of this.channels.values()) {
      const planned = scheduleSource(
        {
          offset_seconds: channel.source.offset_seconds,
          duration_seconds: channel.source.buffer.duration,
        },
        fromPosition,
        when,
        untilPosition,
      );
      const start = planned === null ? null : catchUpStart(planned, context.currentTime);
      if (start === null) {
        continue;
      }
      const node = context.createBufferSource();
      node.buffer = channel.source.buffer;
      node.connect(this.gainFor(channel));
      node.start(start.when, start.offset, start.duration);
      channel.playing.push(node);
      node.addEventListener("ended", () => {
        channel.playing = channel.playing.filter((candidate) => candidate !== node);
        node.disconnect();
      });
    }
  }

  private gainFor(channel: SourceChannel<Buffer, Node>): Node & GainNodeLike<Node> {
    if (channel.gainNode === null) {
      const node = this.getContext().createGain();
      node.connect(this.masterNode());
      channel.gainNode = node;
      this.applyGain(channel.source.id);
    }
    return channel.gainNode;
  }

  private masterNode(): Node & GainNodeLike<Node> {
    if (this.master === null) {
      const context = this.getContext();
      this.master = context.createGain();
      this.master.connect(context.destination);
    }
    return this.master;
  }

  private applyGain(id: string): void {
    const channel = this.channels.get(id);
    const gainNode = channel?.gainNode ?? null;
    if (channel === undefined || gainNode === null) {
      return;
    }
    gainNode.gain.value = channel.source.muted ? 0 : channel.source.gain;
  }

  private halt(): void {
    if (this.scheduler !== null) {
      clearInterval(this.scheduler);
      this.scheduler = null;
    }
    for (const channel of this.channels.values()) {
      this.stopNodes(channel);
    }
    this.clock = null;
    this.nextIterationAt = null;
  }

  private stopNodes(channel: SourceChannel<Buffer, Node>): void {
    for (const node of channel.playing) {
      node.stop();
      node.disconnect();
    }
    channel.playing = [];
  }

  private publish(): void {
    this.snapshot = {
      status: this.status,
      loop: this.loop,
      duration: this.duration,
      sourceIds: [...this.channels.keys()],
    };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function createTransport(getContext: () => AudioContext): Transport {
  return new Transport<AudioBuffer, AudioNode>(getContext);
}
