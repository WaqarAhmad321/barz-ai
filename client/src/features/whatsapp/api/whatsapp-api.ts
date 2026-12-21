import { queryOptions } from "@tanstack/react-query";
import { whatsappLinkCode, whatsappStatus } from "@barz/shared";
import { http } from "@/shared/api/http";
import { queryKeyRoots } from "@/shared/api/query-keys";
import { request } from "@/shared/api/request";

export const whatsappKeys = {
  all: () => queryKeyRoots.whatsapp,
  status: () => [...queryKeyRoots.whatsapp, "status"] as const,
};

export const whatsappStatusQuery = queryOptions({
  queryKey: whatsappKeys.status(),
  queryFn: ({ signal }) => request(whatsappStatus, { method: "GET", url: "/me/whatsapp", signal }),
});

export function createLinkCode() {
  return request(whatsappLinkCode, { method: "POST", url: "/me/whatsapp/link-codes" });
}

export async function unlinkWhatsapp(): Promise<void> {
  await http.delete("/me/whatsapp");
}
