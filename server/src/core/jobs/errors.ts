import { JOB_ERROR_CODE_MAX_LENGTH, JOB_ERROR_MESSAGE_MAX_LENGTH } from "@barz/shared";

export class PermanentJobError extends Error {
  readonly code: string;

  // message is shown to the artist through GET /jobs/{id}; keep internals in the log.
  constructor(code: string, message: string, options: { cause?: unknown } = {}) {
    super(message.slice(0, JOB_ERROR_MESSAGE_MAX_LENGTH), options);
    this.name = "PermanentJobError";
    this.code = code.slice(0, JOB_ERROR_CODE_MAX_LENGTH);
  }
}

export class JobDeferred extends Error {
  readonly delayMs: number;

  constructor(delayMs: number) {
    super(`Deferred for ${String(delayMs)} ms.`);
    this.name = "JobDeferred";
    this.delayMs = Math.max(0, Math.round(delayMs));
  }
}

export class RetryableJobError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options: { cause?: unknown } = {}) {
    super(message.slice(0, JOB_ERROR_MESSAGE_MAX_LENGTH), options);
    this.name = "RetryableJobError";
    this.code = code.slice(0, JOB_ERROR_CODE_MAX_LENGTH);
  }
}
