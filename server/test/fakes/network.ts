import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import type {
  DownloadNetwork,
  PinnedRequest,
  ResolvedAddress,
} from "../../src/core/net/download.js";

export interface StubRequest {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: string;
}

export type StubHandler = (req: StubRequest, res: ServerResponse) => void;

// A local HTTP server at the process edge, playing the internet, WAHA or n8n. Unknown paths 404.
export class StubServer {
  readonly requests: StubRequest[] = [];
  private readonly routes = new Map<string, StubHandler>();
  private readonly server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const path = req.url ?? "/";
      const recorded = {
        method: req.method ?? "GET",
        path,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      this.requests.push(recorded);
      const handler = this.routes.get(path.split("?")[0] ?? path);
      if (handler === undefined) {
        res.writeHead(404).end();
        return;
      }
      handler(recorded, res);
    });
  });

  route(path: string, handler: StubHandler): void {
    this.routes.set(path, handler);
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
  }

  get port(): number {
    const address = this.server.address();
    if (address === null || typeof address === "string") throw new Error("Start the stub first.");
    return address.port;
  }

  get origin(): string {
    return `http://127.0.0.1:${String(this.port)}`;
  }

  requestsTo(path: string): StubRequest[] {
    return this.requests.filter((req) => req.path === path);
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }
}

export function sendAudio(body: Buffer, contentType = "audio/wav"): StubHandler {
  return (_req, res) => {
    res.writeHead(200, { "content-type": contentType, "content-length": body.length });
    res.end(body);
  };
}

// The safe downloader's edge: names resolve to the addresses a test sets, and every pinned
// HTTPS connection is answered by the stub server, so the guard and the pipeline run for real.
export class FakeNetwork implements DownloadNetwork {
  readonly hosts = new Map<string, string[]>();
  readonly opened: { host: string; address: string }[] = [];

  private readonly server: StubServer;

  constructor(server: StubServer) {
    this.server = server;
  }

  resolve(hostname: string): Promise<ResolvedAddress[]> {
    const addresses = this.hosts.get(hostname);
    if (addresses === undefined) {
      return Promise.reject(new Error(`getaddrinfo ENOTFOUND ${hostname}`));
    }
    return Promise.resolve(addresses.map((address) => ({ address, family: isIP(address) })));
  }

  open({ url, address, signal }: PinnedRequest): Promise<IncomingMessage> {
    this.opened.push({ host: url.hostname, address: address.address });
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: this.server.port,
          path: `${url.pathname}${url.search}`,
          headers: { host: url.host },
          signal,
        },
        resolve,
      );
      req.once("error", reject);
      req.end();
    });
  }
}
