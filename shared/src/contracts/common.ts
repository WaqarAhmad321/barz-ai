import { z } from "zod";

export const API_BASE_PATH = "/api/v1";
export const PAGE_LIMIT_DEFAULT = 20;
export const PAGE_LIMIT_MAX = 100;
const CURSOR_MAX_LENGTH = 512;

export const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Must be a 24-character hexadecimal id.")
  .meta({
    id: "ObjectId",
    description: "A 24-character hexadecimal record id.",
    example: "65f1c0ffee0123456789abcd",
  });
export type ObjectId = z.infer<typeof objectId>;

export const timestamp = z.iso
  .datetime()
  .meta({ description: "An RFC 3339 timestamp in UTC.", example: "2026-11-26T10:15:00.000Z" });
export type Timestamp = z.infer<typeof timestamp>;

export const cursor = z
  .string()
  .min(1)
  .max(CURSOR_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/, "Must be a cursor returned by a previous page.")
  .meta({ description: "Opaque cursor from the previous page's next_cursor." });

export const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
  cursor: cursor.optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export function pageOf<Item extends z.ZodType>(item: Item) {
  return z.object({
    items: z.array(item),
    next_cursor: cursor.nullable(),
  });
}
export interface Page<Item> {
  items: Item[];
  next_cursor: string | null;
}

export const problemDetails = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int().min(400).max(599),
    detail: z.string().optional(),
    instance: z.string().optional(),
    code: z
      .string()
      .optional()
      .meta({ description: "Stable machine-readable error code for the client to branch on." }),
    errors: z
      .record(z.string(), z.array(z.string()))
      .optional()
      .meta({ description: "Field path to messages, present on 400 validation errors." }),
  })
  .meta({ id: "Problem", description: "RFC 9457 problem details." });
export type ProblemDetails = z.infer<typeof problemDetails>;

export const PROBLEM_CONTENT_TYPE = "application/problem+json";
