import { Outlet } from "react-router";
import { MAIN_CONTENT_ID } from "@/shared/a11y/page-title-utils";

export function BareLayout() {
  return (
    <main id={MAIN_CONTENT_ID} className="flex min-h-svh flex-1 flex-col">
      <Outlet />
    </main>
  );
}
