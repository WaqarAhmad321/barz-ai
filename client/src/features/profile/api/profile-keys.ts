import { queryOptions } from "@tanstack/react-query";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { fetchProfile } from "./profile-api";

export const profileKeys = {
  mine: () => [...queryKeyRoots.profile, "me"] as const,
};

export const profileQuery = queryOptions({
  queryKey: profileKeys.mine(),
  queryFn: ({ signal }) => fetchProfile(signal),
});
