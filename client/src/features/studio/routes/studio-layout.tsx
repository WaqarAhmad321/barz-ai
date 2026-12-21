import { Outlet, useParams } from "react-router";
import { SongStudio, type StudioChrome } from "@/features/songs";
import { TransportProvider } from "@/shared/audio/transport-provider";
import { StudioRail } from "../components/studio-rail";
import { TimelineDock } from "../components/timeline-dock";
import { TransportBar } from "../components/transport-bar";
import { StudioSession } from "../shell/session-provider";
import { TimelineProvider } from "../shell/timeline-provider";

const chrome: StudioChrome = {
  Rail: StudioRail,
  Dock: TimelineDock,
  Transport: TransportBar,
  Session: StudioSession,
};

export function StudioLayout() {
  const { songId } = useParams();
  if (songId === undefined) {
    throw new Error("The studio layout needs a :songId route parameter.");
  }
  return (
    <TransportProvider key={songId}>
      <TimelineProvider>
        <SongStudio songId={songId} chrome={chrome}>
          <Outlet />
        </SongStudio>
      </TimelineProvider>
    </TransportProvider>
  );
}
