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

export function useTransportFrame(onFrame: (positionSeconds: number) => void): void {
  const transport = useTransport();
  const { status } = useTransportState();
  const frame = useEffectEvent(onFrame);

  useEffect(() => {
    frame(transport.position());
    if (status !== "playing") {
      return;
    }
    let handle = requestAnimationFrame(function draw() {
      frame(transport.position());
      handle = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [transport, status]);
}

export function useTransportPosition(): number {
  const transport = useTransport();
  const [position, setPosition] = useState(() => transport.position());
  useTransportFrame(setPosition);
  return position;
}
