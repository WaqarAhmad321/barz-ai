import type { z } from "zod";
import { NotFoundError } from "./errors.js";

// A malformed id is a 404 like an unknown one, so ids never cause a cast error or reveal anything.
export function parseParamsOrNotFound<Schema extends z.ZodType>(
  schema: Schema,
  params: unknown,
): z.output<Schema> {
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    throw new NotFoundError();
  }
  return parsed.data;
}
