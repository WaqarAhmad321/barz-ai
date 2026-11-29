import type { ReactNode } from "react";
import { StudioSlotsContext, type StudioSlots } from "./slots";

export function StudioSlotsProvider({
  slots,
  children,
}: {
  slots: StudioSlots;
  children: ReactNode;
}) {
  return <StudioSlotsContext value={slots}>{children}</StudioSlotsContext>;
}
