import { z } from "zod";
import { API_BASE_PATH } from "@barz/shared";

const clientEnvSchema = z.object({
  VITE_API_BASE_URL: z
    .string()
    .regex(/^(https?:\/\/[^/\s]+)?\/\S*$/, "Must be an absolute path or an http(s) URL.")
    .default(API_BASE_PATH),
});

const env = clientEnvSchema.parse(import.meta.env);

export const clientConfig = {
  apiBaseUrl: env.VITE_API_BASE_URL,
} as const;
