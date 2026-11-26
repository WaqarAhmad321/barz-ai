import { toast } from "sonner";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";

const SUCCESS_DURATION_MS = 4_000;
const ERROR_DURATION_MS = 8_000;

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

export function notifySuccess(message: string, action?: ToastAction): void {
  toast.success(message, { duration: SUCCESS_DURATION_MS, ...(action ? { action } : {}) });
}

export function notifyError(error: ApiError | string, action?: ToastAction): void {
  const message = error instanceof ApiError ? messageForError(error) : error;
  toast.error(message, { duration: ERROR_DURATION_MS, ...(action ? { action } : {}) });
}
