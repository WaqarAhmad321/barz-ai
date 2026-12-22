import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Transport } from "./transport";

interface StartCall {
  readonly when: number;
  readonly offset: number;
  readonly duration: number;
}

class FakeParam {
  value = 1;
}

class FakeNode extends EventTarget {
  connect(destination: FakeNode): FakeNode {
    return destination;
  }
  disconnect(): void {
    return;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

interface FakeBuffer {
  readonly duration: number;
}

class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  stopped = false;
  private readonly log: StartCall[];
  constructor(log: StartCall[]) {
    super();
    this.log = log;
  }
  start(when: number, offset: number, duration: number): void {
    this.log.push({ when, offset, duration });
  }
  stop(): void {
    this.stopped = true;
  }
}

class FakeContext {
  currentTime = 0;
  state = "running";
  readonly destination = new FakeNode();
  readonly starts: StartCall[] = [];
  createGain(): FakeGain {
    return new FakeGain();
  }
  createBufferSource(): FakeBufferSource {
    return new FakeBufferSource(this.starts);
  }
  resume(): Promise<void> {
    this.state = "running";
    return Promise.resolve();
  }
}

function buffer(duration: number): FakeBuffer {
  return { duration };
}

let context: FakeContext;
let transport: Transport<FakeBuffer, FakeNode>;

beforeEach(() => {
  vi.useFakeTimers();
  context = new FakeContext();
  transport = new Transport<FakeBuffer, FakeNode>(() => context);
  transport.setSource({
    id: "beat",
    buffer: buffer(180),
    offset_seconds: 0,
    gain: 1,
    muted: false,
  });
  transport.setSource({ id: "take", buffer: buffer(30), offset_seconds: 8, gain: 1, muted: false });
});

afterEach(() => {
  transport.dispose();
  vi.useRealTimers();
});

describe("Transport", () => {
  it("starts every source on the same context time", async () => {
    await transport.play();
    expect(context.starts).toHaveLength(2);
    const [beat, take] = context.starts;
    expect(beat?.when).toBeCloseTo(0.05);
    expect(take?.when).toBeCloseTo(8.05);
    expect(transport.getSnapshot().status).toBe("playing");
  });

  it("keeps its position through pause and resume", async () => {
    await transport.play();
    context.currentTime = 2.05;
    transport.pause();
    expect(transport.position()).toBeCloseTo(2);
    context.starts.length = 0;
    await transport.play();
    expect(context.starts[0]?.offset).toBeCloseTo(2);
  });

  it("reschedules from the new place on seek while playing", async () => {
    await transport.play();
    context.starts.length = 0;
    transport.seek(10);
    expect(context.starts.map((call) => call.offset)).toEqual([10, 2]);
  });

  it("clamps a seek to the end of what is loaded", () => {
    transport.seek(500);
    expect(transport.position()).toBe(180);
  });

  it("keeps a seek made before any source loads and plays from it", async () => {
    const empty = new Transport<FakeBuffer, FakeNode>(() => context);
    empty.seek(12);
    expect(empty.position()).toBe(12);
    empty.setSource({ id: "beat", buffer: buffer(60), offset_seconds: 0, gain: 1, muted: false });
    context.starts.length = 0;
    await empty.play();
    expect(context.starts[0]?.offset).toBeCloseTo(12);
    empty.dispose();
  });

  it("returns to where play started on stop", async () => {
    transport.seek(5);
    await transport.play();
    context.currentTime = 4;
    transport.stop();
    expect(transport.position()).toBe(5);
    expect(transport.getSnapshot().status).toBe("stopped");
  });

  it("schedules the next loop pass before it is due", async () => {
    transport.setLoop({ start: 0, end: 4 });
    await transport.play();
    expect(context.starts[0]).toMatchObject({ offset: 0, duration: 4 });
    context.currentTime = 3.9;
    vi.advanceTimersByTime(60);
    const passTwo = context.starts.filter((call) => call.when > 4);
    expect(passTwo).toHaveLength(1);
    expect(passTwo[0]?.when).toBeCloseTo(4.05);
    expect(passTwo[0]).toMatchObject({ offset: 0, duration: 4 });
  });

  it("starts once when play is pressed again while the context is resuming", async () => {
    context.state = "suspended";
    let finishResume: (() => void) | undefined;
    context.resume = () =>
      new Promise<void>((resolve) => {
        finishResume = () => {
          context.state = "running";
          resolve();
        };
      });
    const first = transport.play();
    const second = transport.play();
    finishResume?.();
    await Promise.all([first, second]);
    expect(context.starts).toHaveLength(2);
    expect(transport.getSnapshot().status).toBe("playing");
    transport.pause();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start after a stop pressed while the context is resuming", async () => {
    context.state = "suspended";
    let finishResume: (() => void) | undefined;
    context.resume = () =>
      new Promise<void>((resolve) => {
        finishResume = resolve;
      });
    const pending = transport.play();
    transport.stop();
    finishResume?.();
    await pending;
    expect(context.starts).toHaveLength(0);
    expect(transport.getSnapshot().status).toBe("stopped");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a late loop pass on the clock when the main thread stalls", async () => {
    transport.setLoop({ start: 0, end: 4 });
    await transport.play();
    context.currentTime = 4.5;
    vi.advanceTimersByTime(60);
    const passTwo = context.starts.filter((call) => call.when > 4);
    expect(passTwo).toHaveLength(1);
    expect(passTwo[0]?.when).toBeCloseTo(4.5);
    expect(passTwo[0]?.offset).toBeCloseTo(0.45);
    expect(passTwo[0]?.duration).toBeCloseTo(3.55);
    expect(transport.position()).toBeCloseTo(0.45);
    const passTwoEnds = (passTwo[0]?.when ?? 0) + (passTwo[0]?.duration ?? 0);
    expect(passTwoEnds).toBeCloseTo(8.05);
  });

  it("schedules the next pass of a loop shorter than the lookahead at once", async () => {
    transport.setLoop({ start: 0, end: 0.1 });
    await transport.play();
    expect(context.starts.filter((call) => call.when > 0.1).length).toBeGreaterThan(0);
  });

  it("gives schedulers a shared clock while playing", async () => {
    expect(transport.contextTimeAt(1)).toBeNull();
    await transport.play();
    expect(transport.contextTimeAt(1)).toBeCloseTo(1.05);
    expect(transport.transportTimeAt(3.05)).toBeCloseTo(3);
  });
  it("starts at an exact context time from a given place, and stop returns there", () => {
    context.currentTime = 1;
    transport.playAt(3.5, 10);
    const [beat, take] = context.starts;
    expect(beat).toEqual({ when: 3.5, offset: 10, duration: 170 });
    expect(take?.when).toBeCloseTo(3.5);
    expect(take?.offset).toBeCloseTo(2);
    expect(transport.contextTimeAt(10)).toBeCloseTo(3.5);
    context.currentTime = 5.5;
    expect(transport.position()).toBeCloseTo(12);
    transport.stop();
    expect(transport.position()).toBe(10);
  });
});

describe("Transport playing a take in full", () => {
  beforeEach(() => {
    transport.setSource({
      id: "take",
      buffer: buffer(200),
      offset_seconds: -2.5,
      gain: 1,
      muted: false,
    });
  });

  it("plays a count-in take from its first sample to its last, past the beat's end", async () => {
    await transport.playFrom(-2.5);
    expect(context.starts).toEqual([
      { when: 2.55, offset: 0, duration: 180 },
      { when: 0.05, offset: 0, duration: 200 },
    ]);
    context.currentTime = 1.05;
    expect(transport.position()).toBeCloseTo(-1.5);
    context.currentTime = 190;
    vi.advanceTimersByTime(60);
    expect(transport.getSnapshot().status).toBe("playing");
    context.currentTime = 197.6;
    vi.advanceTimersByTime(60);
    expect(transport.position()).toBeCloseTo(195.05, 0);
  });

  it("drops a loop left on, which would cut the take at the loop's end", async () => {
    transport.setLoop({ start: 0, end: 4 });
    await transport.playFrom(-2.5);
    expect(transport.getSnapshot().loop).toBeNull();
    expect(context.starts.at(-1)?.duration).toBe(200);
  });

  it("starts over after playing to the end instead of repeating the tail", async () => {
    transport.seek(190);
    await transport.play();
    context.currentTime = 10;
    vi.advanceTimersByTime(60);
    expect(transport.getSnapshot().status).toBe("stopped");
    expect(transport.position()).toBe(0);
  });
});

describe("Transport outputs", () => {
  it("hands out one stable post-fader node per source and none for an unknown one", () => {
    const take = transport.output("take");
    expect(take).toBeInstanceOf(FakeGain);
    expect(transport.output("take")).toBe(take);
    expect(transport.output("beat")).not.toBe(take);
    expect(transport.output("missing")).toBeNull();
  });

  it("applies the source's gain and mute to its output", () => {
    const take = transport.output("take");
    transport.setGain("take", 0.5);
    expect(take instanceof FakeGain ? take.gain.value : null).toBe(0.5);
    transport.setMuted("take", true);
    expect(take instanceof FakeGain ? take.gain.value : null).toBe(0);
  });

  it("has one master output", () => {
    expect(transport.masterOutput()).toBe(transport.masterOutput());
  });
});
