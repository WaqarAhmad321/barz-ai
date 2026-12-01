import { profile, type ProfilePatch } from "@barz/shared";
import { http } from "@/shared/api/http";
import { request } from "@/shared/api/request";

export function fetchProfile(signal?: AbortSignal) {
  return request(profile, {
    method: "GET",
    url: "/me/profile",
    ...(signal === undefined ? {} : { signal }),
  });
}

export function saveProfile(patch: ProfilePatch) {
  return request(profile, {
    method: "PATCH",
    url: "/me/profile",
    data: patch,
  });
}

export function uploadAvatar(file: File, onProgress: (fraction: number) => void) {
  const body = new FormData();
  body.append("file", file);
  return request(profile, {
    method: "PUT",
    url: "/me/avatar",
    data: body,
    onUploadProgress: (event) => {
      if (event.total !== undefined && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    },
  });
}

export async function removeAvatar(): Promise<void> {
  await http.delete("/me/avatar");
}
