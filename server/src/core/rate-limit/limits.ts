import type { Clock } from "../clock.js";
import { RateLimitedError } from "../http/errors.js";
import type { RateLimitStore } from "./rate-limit.store.js";
import { isAtLimit, isOverLimit, secondsUntilReset, type RateLimitPolicy } from "./window.js";

export interface Limits {
  check(policy: RateLimitPolicy, key: string): Promise<void>;
  hit(policy: RateLimitPolicy, key: string): Promise<void>;
  reset(policy: RateLimitPolicy, key: string): Promise<void>;
}

const storeId = (policy: RateLimitPolicy, key: string) => `${policy.name}:${key}`;

export function createLimits(store: RateLimitStore, clock: Clock): Limits {
  return {
    async check(policy, key) {
      const now = clock.now();
      const state = await store.peek(storeId(policy, key));
      if (state !== null && isAtLimit(state, policy.limit, now)) {
        throw new RateLimitedError(secondsUntilReset(state.expires_at, now));
      }
    },

    async hit(policy, key) {
      const state = await store.hit(storeId(policy, key), policy.window_ms);
      if (isOverLimit(state, policy.limit)) {
        throw new RateLimitedError(secondsUntilReset(state.expires_at, clock.now()));
      }
    },

    async reset(policy, key) {
      await store.reset(storeId(policy, key));
    },
  };
}
