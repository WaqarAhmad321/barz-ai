import { PageTitle } from "@/shared/a11y/page-title";

export function ProfilePage() {
  return (
    <>
      <PageTitle parts={["Artist profile"]} />
      <h1 className="type-display">Artist profile</h1>
    </>
  );
}
