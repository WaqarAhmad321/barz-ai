import { Outlet, useParams } from "react-router";
import { StudioFrame } from "@/shared/studio/studio-frame";

export function StudioLayout() {
  const { songId } = useParams();
  if (songId === undefined) {
    throw new Error("The studio layout needs a :songId route parameter.");
  }
  return (
    <StudioFrame songId={songId}>
      <div className="mx-auto w-full max-w-lyrics px-4 py-8 md:px-8">
        <Outlet />
      </div>
    </StudioFrame>
  );
}
