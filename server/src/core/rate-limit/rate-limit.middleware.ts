import type { Request, RequestHandler } from "express";
import {
  ipKeyGenerator,
  rateLimit,
  type ClientRateLimitInfo,
  type Options,
  type Store,
} from "express-rate-limit";
import type { Clock } from "../clock.js";
import { RateLimitedError } from "../http/errors.js";
import { findRequestUser } from "../http/session.js";
import type { RateLimitStore } from "./rate-limit.store.js";
import type { RateLimitPolicy, WindowState } from "./window.js";

const IPV6_SUBNET_BITS = 56;
const DEFAULT_WINDOW_MS = 60_000;

export const GENERAL_POLICY = {
  name: "general",
  user_limit: 600,
  anonymous_limit: 300,
  window_ms: 60_000,
} as const;

export function clientIpKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? "unknown", IPV6_SUBNET_BITS);
}

// express-rate-limit derives RateLimit and Retry-After from the wall clock, while windows follow
// the injected clock; the reset time is handed over as "now plus what is left".
class MongoRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = DEFAULT_WINDOW_MS;
  private readonly store: RateLimitStore;
  private readonly clock: Clock;

  constructor(store: RateLimitStore, clock: Clock, prefix: string) {
    this.store = store;
    this.clock = clock;
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private info(state: WindowState): ClientRateLimitInfo {
    const left = state.expires_at.getTime() - this.clock.now().getTime();
    return { totalHits: state.hits, resetTime: new Date(Date.now() + Math.max(0, left)) };
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const state = await this.store.peek(this.prefix + key);
    return state === null ? undefined : this.info(state);
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    return this.info(await this.store.hit(this.prefix + key, this.windowMs));
  }

  async decrement(key: string): Promise<void> {
    await this.store.unhit(this.prefix + key);
  }

  async resetKey(key: string): Promise<void> {
    await this.store.reset(this.prefix + key);
  }
}

function retryAfterSeconds(header: unknown): number {
  const value = typeof header === "number" ? header : Number(header);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export interface RateLimitOptions {
  key: (req: Request) => string;
  limit?: (req: Request) => number;
  // Let requests through when MongoDB can't count them, so health answers during an outage.
  fail_open?: boolean;
}

export type RateLimitFactory = (
  policy: RateLimitPolicy,
  options: RateLimitOptions,
) => RequestHandler;

export function createRateLimitFactory(store: RateLimitStore, clock: Clock): RateLimitFactory {
  return (policy, options) =>
    rateLimit({
      windowMs: policy.window_ms,
      limit: options.limit ?? policy.limit,
      identifier: policy.name,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      keyGenerator: options.key,
      store: new MongoRateLimitStore(store, clock, `${policy.name}:`),
      passOnStoreError: options.fail_open ?? false,
      handler: (_req, res, next) => {
        next(new RateLimitedError(retryAfterSeconds(res.getHeader("Retry-After"))));
      },
    });
}

export function generalRateLimit(factory: RateLimitFactory): RequestHandler {
  return factory(
    {
      name: GENERAL_POLICY.name,
      limit: GENERAL_POLICY.anonymous_limit,
      window_ms: GENERAL_POLICY.window_ms,
    },
    {
      key: (req) => {
        const user = findRequestUser(req);
        return user === null ? `ip:${clientIpKey(req)}` : `user:${user.id}`;
      },
      limit: (req) =>
        findRequestUser(req) === null ? GENERAL_POLICY.anonymous_limit : GENERAL_POLICY.user_limit,
      fail_open: true,
    },
  );
}
