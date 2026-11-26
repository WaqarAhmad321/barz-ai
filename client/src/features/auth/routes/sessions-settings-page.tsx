import { PageTitle } from "@/shared/a11y/page-title";

export function SessionsSettingsPage() {
  return (
    <>
      <PageTitle parts={["Signed-in devices"]} />
      <h1 className="type-display">Signed-in devices</h1>
    </>
  );
}
