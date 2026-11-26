import { useSyncExternalStore } from "react";
import type { z } from "zod";
import { readStored, writeStored } from "@/shared/storage/device-storage";

export interface DevicePreference<Value extends string> {
  readonly key: string;
  get: () => Value;
  set: (value: Value) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createDevicePreference<Value extends string>(
  key: string,
  schema: z.ZodType<Value>,
  fallback: Value,
): DevicePreference<Value> {
  const listeners = new Set<() => void>();
  let current = readStored("local", key, schema) ?? fallback;

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function onStorage(event: StorageEvent): void {
    if (event.key !== key) {
      return;
    }
    current = readStored("local", key, schema) ?? fallback;
    notify();
  }

  return {
    key,
    get: () => current,
    set(value) {
      current = value;
      writeStored("local", key, value);
      notify();
    },
    subscribe(listener) {
      if (listeners.size === 0) {
        window.addEventListener("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener("storage", onStorage);
        }
      };
    },
  };
}

export function usePreference<Value extends string>(preference: DevicePreference<Value>): Value {
  return useSyncExternalStore(preference.subscribe, preference.get, preference.get);
}
