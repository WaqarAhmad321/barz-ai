import { ApiStatusCard } from "@/features/system-status/components/api-status-card";

export function HomePage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Studio</h1>
      <ApiStatusCard />
    </div>
  );
}
