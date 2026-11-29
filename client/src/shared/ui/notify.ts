import type { toast as sonnerToast } from "sonner";
import { ApiError } from "@/shared/api/api-error";
import { messageForError } from "@/shared/api/error-message";

const SUCCESS_DURATION_MS = 4_000;
const ERROR_DURATION_MS = 8_000;

export interface ToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

type Toast = typeof sonnerToast;

// sonner loads after first paint to keep it out of the sign-in route's initial JS; a toast sent
// before the Toaster mounts is replayed when it subscribes.
function withToast(show: (toast: Toast) => void): void {
  import("sonner").then(
    ({ toast }) => {
      show(toast);
    },
    (error: unknown) => {
      console.error("The notifications module failed to load.", error);
    },
  );
}

export function notifySuccess(message: string, action?: ToastAction): void {
  withToast((toast) =>
    toast.success(message, { duration: SUCCESS_DURATION_MS, ...(action ? { action } : {}) }),
  );
}

export function notifyError(error: ApiError | string, action?: ToastAction): void {
  const message = error instanceof ApiError ? messageForError(error) : error;
  withToast((toast) =>
    toast.error(message, { duration: ERROR_DURATION_MS, ...(action ? { action } : {}) }),
  );
}
