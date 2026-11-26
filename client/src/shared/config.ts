import { z } from "zod";
import { API_BASE_PATH } from "@barz/shared";

const clientEnvSchema = z.object({
  VITE_API_BASE_URL: z
    .string()
    .regex(/^(https?:\/\/[^/\s]+)?\/\S*$/, "Must be an absolute path or an http(s) URL.")
    .default(API_BASE_PATH),
});

const parsedEnv = clientEnvSchema.safeParse(import.meta.env);

export const configProblem: z.ZodError | null = parsedEnv.success ? null : parsedEnv.error;

export const clientConfig = {
  apiBaseUrl: parsedEnv.success ? parsedEnv.data.VITE_API_BASE_URL : API_BASE_PATH,
} as const;
