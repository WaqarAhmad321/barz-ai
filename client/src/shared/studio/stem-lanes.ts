import { AudioLines, Drum, Guitar, Mic, type LucideIcon } from "lucide-react";
import type { StemName } from "@barz/shared";

// How the timeline's stem lanes and the stems tray name and mark each stem.
export const STEM_LANE_LOOKS: Readonly<Record<StemName, { label: string; icon: LucideIcon }>> = {
  vocals: { label: "Vocals", icon: Mic },
  drums: { label: "Drums", icon: Drum },
  bass: { label: "Bass", icon: Guitar },
  other: { label: "Other", icon: AudioLines },
};
