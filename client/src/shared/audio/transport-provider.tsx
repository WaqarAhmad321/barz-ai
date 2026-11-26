import { useEffect, useState, type ReactNode } from "react";
import { getAudioContext } from "./audio-context";
import { createTransport } from "./transport";
import { TransportContext } from "./transport-context";

export function TransportProvider({ children }: { children: ReactNode }) {
  const [transport] = useState(() => createTransport(getAudioContext));
  useEffect(
    () => () => {
      transport.dispose();
    },
    [transport],
  );
  return <TransportContext value={transport}>{children}</TransportContext>;
}
