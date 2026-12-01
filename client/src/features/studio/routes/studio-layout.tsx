import { Outlet, useParams } from "react-router";
import { SongStudio } from "@/features/songs";

export function StudioLayout() {
  const { songId } = useParams();
  if (songId === undefined) {
    throw new Error("The studio layout needs a :songId route parameter.");
  }
  return (
    <SongStudio songId={songId}>
      <Outlet />
    </SongStudio>
  );
}
