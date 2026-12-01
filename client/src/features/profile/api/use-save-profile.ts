import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { saveProfile } from "./profile-api";
import { profileQuery } from "./profile-keys";

export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveProfile,
    meta: { errorsShownInline: true },
    onSuccess: async (saved) => {
      queryClient.setQueryData(profileQuery.queryKey, saved);
      await queryClient.invalidateQueries({ queryKey: queryKeyRoots.session });
    },
  });
}
