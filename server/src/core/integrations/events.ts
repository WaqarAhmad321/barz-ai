import type { ClientSession } from "mongoose";
import { z } from "zod";
import type { Logger } from "../logger.js";
import { PermanentJobError, RetryableJobError } from "../jobs/errors.js";
import type { JobQueue } from "../jobs/queue.js";

export const INTEGRATION_EVENTS = ["beat_imported", "beat_import_failed"] as const;
export type IntegrationEvent = (typeof INTEGRATION_EVENTS)[number];

const SEND_TIMEOUT_MS = 10_000;
const SERVER_ERROR_MIN = 500;
const EVENT_DATA_MAX_KEYS = 10;

const eventData = z
  .record(z.string(), z.union([z.string(), z.number(), z.null()]))
  .refine((data) => Object.keys(data).length <= EVENT_DATA_MAX_KEYS);
export type IntegrationEventData = z.infer<typeof eventData>;

const sendIntegrationEventPayload = z.strictObject({
  event: z.enum(INTEGRATION_EVENTS),
  data: eventData,
});

export interface EventRecipient {
  phone: string;
  text: string;
}

// Supplied by the module that knows how to reach the artist (whatsapp): the phone and the
// finished message, read when the job runs, so neither is ever stored in a job.
export type EventRecipientResolver = (
  userId: string,
  event: IntegrationEvent,
  data: IntegrationEventData,
) => Promise<EventRecipient | null>;

export interface IntegrationEvents {
  readonly enabled: boolean;
  enqueue(
    event: IntegrationEvent,
    userId: string,
    data: IntegrationEventData,
    options?: { session?: ClientSession },
  ): Promise<void>;
  setRecipientResolver(resolver: EventRecipientResolver): void;
}

interface EventsDeps {
  jobs: JobQueue;
  logger: Logger;
  target: { url: string; token: string } | null;
}

async function post(
  target: { url: string; token: string },
  body: object,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(target.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(SEND_TIMEOUT_MS)]),
      headers: { "content-type": "application/json", "X-Integration-Token": target.token },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new RetryableJobError("event_unreachable", "The message service is unreachable.", {
      cause: error,
    });
  }
  await response.body?.cancel();
  if (response.ok) return;
  if (response.status >= SERVER_ERROR_MIN) {
    throw new RetryableJobError("event_failed", "The message service failed. Retrying.");
  }
  throw new PermanentJobError("event_refused", "The message service refused the event.");
}

// The BARZ to n8n event pipe (core FR-CORE-26): one job per event, retried on 5xx and network
// errors, dropped quietly when n8n is not configured or the artist can't be reached.
export function createIntegrationEvents({ jobs, logger, target }: EventsDeps): IntegrationEvents {
  let resolveRecipient: EventRecipientResolver | null = null;

  jobs.register("send_integration_event", {
    payload_schema: sendIntegrationEventPayload,
    concurrency: 2,
    timeout_ms: 15_000,
    max_attempts: 5,
    delete_on_success: true,
    async handler({ event, data }, ctx) {
      if (target === null || ctx.owner_id === null || resolveRecipient === null) {
        return { sent: false };
      }
      const recipient = await resolveRecipient(ctx.owner_id, event, data);
      if (recipient === null) {
        ctx.logger.info({ event }, "integration event dropped: no recipient");
        return { sent: false };
      }
      await post(target, { event, phone: recipient.phone, text: recipient.text, data }, ctx.signal);
      return { sent: true };
    },
  });

  return {
    enabled: target !== null,

    async enqueue(event, userId, data, options = {}) {
      if (target === null) {
        logger.info({ event }, "integration event skipped: N8N_EVENTS_URL is not set");
        return;
      }
      await jobs.enqueue(
        "send_integration_event",
        { event, data },
        userId,
        options.session === undefined ? {} : { session: options.session },
      );
    },

    setRecipientResolver(resolver) {
      if (resolveRecipient !== null) {
        throw new Error("An integration event recipient resolver is already set.");
      }
      resolveRecipient = resolver;
    },
  };
}
