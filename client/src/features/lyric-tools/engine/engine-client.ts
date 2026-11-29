import type {
  DraftSectionInput,
  FinderOptions,
  FinderResult,
  LyricsAnalysis,
} from "@barz/shared/engine";
import type { EngineRequest, EngineResponse, EngineStatus } from "./protocol";

interface Pending {
  resolve: (response: EngineResponse) => void;
  reject: (error: Error) => void;
}

type WithoutId<Request> = Request extends unknown ? Omit<Request, "id"> : never;

// One worker for the whole app, so the packs are parsed once per tab.
class EngineClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private dataState: "packs" | "rules" = "rules";
  private readonly listeners = new Set<() => void>();

  private connect(): Worker {
    if (this.worker !== null) {
      return this.worker;
    }
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<EngineResponse | EngineStatus>) => {
      const message = event.data;
      if (message.kind === "status") {
        this.dataState = message.data;
        for (const listener of this.listeners) {
          listener();
        }
        return;
      }
      const waiting = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.kind === "error") {
        waiting?.reject(new Error(message.message));
      } else {
        waiting?.resolve(message);
      }
    };
    this.worker = worker;
    return worker;
  }

  private send(request: WithoutId<EngineRequest>): Promise<EngineResponse> {
    const worker = this.connect();
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const message: EngineRequest = { ...request, id };
      worker.postMessage(message);
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.connect();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getData = (): "packs" | "rules" => this.dataState;

  async analyze(
    sections: readonly DraftSectionInput[],
    bpm: number | null,
  ): Promise<LyricsAnalysis> {
    const response = await this.send({ kind: "analyze", sections, bpm });
    if (response.kind !== "analyze") {
      throw new Error("The lyric engine answered the wrong request.");
    }
    return response.analysis;
  }

  async findRhymes(query: string, options: FinderOptions): Promise<FinderResult> {
    const response = await this.send({ kind: "rhymes", query, options });
    if (response.kind !== "rhymes") {
      throw new Error("The lyric engine answered the wrong request.");
    }
    return response.result;
  }
}

export const engineClient = new EngineClient();
