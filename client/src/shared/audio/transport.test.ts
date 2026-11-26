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

  it("gives schedulers a shared clock while playing", async () => {
    expect(transport.contextTimeAt(1)).toBeNull();
    await transport.play();
    expect(transport.contextTimeAt(1)).toBeCloseTo(1.05);
    expect(transport.transportTimeAt(3.05)).toBeCloseTo(3);
  });
});
