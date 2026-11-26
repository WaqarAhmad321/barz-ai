import type { AudioFaultRequest } from "@barz/shared";

type AudioFaultMode = AudioFaultRequest["mode"];
import { AudioRejectedError, AudioUnavailableError, type AudioClient } from "./audio-service.js";

const UNREADABLE_STATUS = 422;

// Test-only (AUDIO_FAULT_INJECTION=true, refused in production): the next N audio calls made for
// one artist fail before reaching the service, so browser journeys can drive failure paths.
export interface AudioFaults {
  arm(userId: string, mode: AudioFaultMode, count: number): void;
  clear(userId: string): void;
  take(userId: string): AudioFaultMode | null;
}

export function createAudioFaults(): AudioFaults {
  const armed = new Map<string, { mode: AudioFaultMode; remaining: number }>();
  return {
    arm(userId, mode, count) {
      armed.set(userId, { mode, remaining: count });
    },
    clear(userId) {
      armed.delete(userId);
    },
    take(userId) {
      const fault = armed.get(userId);
      if (fault === undefined) {
        return null;
      }
      fault.remaining -= 1;
      if (fault.remaining <= 0) {
        armed.delete(userId);
      }
      return fault.mode;
    },
  };
}

export function withAudioFaults(client: AudioClient, faults: AudioFaults): AudioClient {
  return {
    request(path, body, schema, options = {}) {
      const mode = options.userId === undefined ? null : faults.take(options.userId);
      if (mode === "unavailable") {
        return Promise.reject(new AudioUnavailableError());
      }
      if (mode === "rejected") {
        return Promise.reject(new AudioRejectedError("audio_unreadable", UNREADABLE_STATUS));
      }
      return client.request(path, body, schema, options);
    },
    health() {
      return client.health();
    },
  };
}
