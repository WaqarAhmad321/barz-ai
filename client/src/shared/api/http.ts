import axios from "axios";
import { clientConfig } from "@/shared/config";
import { toApiError } from "./api-error";

const REQUEST_TIMEOUT_MS = 15_000;

export const http = axios.create({
  baseURL: clientConfig.apiBaseUrl,
  withCredentials: true,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { Accept: "application/json" },
});

http.interceptors.response.use(undefined, (error: unknown) => Promise.reject(toApiError(error)));
