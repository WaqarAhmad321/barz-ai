import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import type { Transport, TransportSnapshot } from "./transport";

export const TransportContext = createContext<Transport | null>(null);

export function useTransport(): Transport {
  const transport = use(TransportContext);
  if (transport === null) {
    throw new Error("useTransport needs a TransportProvider above it.");
  }
  return transport;
}

export function useTransportState(): TransportSnapshot {
  const transport = useTransport();
  return useSyncExternalStore(transport.subscribe, transport.getSnapshot, transport.getSnapshot);
}

// Calls back on every animation frame while playing, and once on each transport change (a seek
// while stopped moves the position without any frames running).
export function useTransportFrame(onFrame: (positionSeconds: number) => void): void {
  const transport = useTransport();
  const snapshot = useTransportState();
  const frame = useEffectEvent(onFrame);

  useEffect(() => {
    frame(transport.position());
    if (snapshot.status !== "playing") {
      return;
    }
    let handle = requestAnimationFrame(function draw() {
      frame(transport.position());
      handle = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [transport, snapshot]);
}

export function useTransportPosition(): number {
  const transport = useTransport();
  const [position, setPosition] = useState(() => transport.position());
  useTransportFrame(setPosition);
  return position;
}
