import { RouterProvider } from "react-router/dom";
import { StudioSlotsProvider } from "@/shared/studio/studio-slots-provider";
import { AppProviders } from "./providers";
import { router } from "./router";
import { studioSlots } from "./studio-slots";

export function App() {
  return (
    <AppProviders>
      <StudioSlotsProvider slots={studioSlots}>
        <RouterProvider router={router} />
      </StudioSlotsProvider>
    </AppProviders>
  );
}
