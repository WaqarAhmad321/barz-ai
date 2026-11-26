import type { AxiosRequestConfig } from "axios";
import type { z } from "zod";
import { contractError } from "./api-error";
import { http } from "./http";

export async function request<Schema extends z.ZodType>(
  schema: Schema,
  config: AxiosRequestConfig,
): Promise<z.infer<Schema>> {
  const response = await http.request<unknown>(config);
  const parsed = schema.safeParse(response.data);
  if (!parsed.success) {
    if (import.meta.env.DEV) {
      console.error(
        `Response from ${config.url ?? "the API"} broke its contract`,
        parsed.error.issues,
      );
    }
    throw contractError(parsed.error, response.status);
  }
  return parsed.data;
}
