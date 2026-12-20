import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { cursor, objectId, PAGE_LIMIT_MAX, timestamp } from "./common.js";
import { created, endpoint, noContent, ok } from "./http.js";
import { multiLineText } from "./text.js";

export const IDEA_TEXT_MAX = 2000;
export const IDEA_LINKS_MAX = 5;
export const IDEA_LINK_MAX = 2048;
export const IDEAS_PER_USER_MAX = 500;
export const IDEAS_PAGE_DEFAULT = 30;
export const IDEA_PREVIEW_MAX = 120;
export const IDEA_SOURCES = ["web", "whatsapp"] as const;
export const ideaSource = z.enum(IDEA_SOURCES).meta({ id: "IdeaSource" });
export type IdeaSource = z.infer<typeof ideaSource>;

export const ideaText = multiLineText({ min: 1, max: IDEA_TEXT_MAX });

export const ideaLink = z
  .string()
  .trim()
  .max(IDEA_LINK_MAX)
  .refine((value) => URL.canParse(value) && new URL(value).protocol === "https:", {
    error: "Must be an https link.",
  })
  .meta({ description: "An https URL of at most 2,048 characters." });

export const idea = z
  .object({
    id: objectId,
    text: z.string(),
    links: z.array(z.string()).max(IDEA_LINKS_MAX),
    source: ideaSource,
    song_id: objectId.nullable(),
    created_at: timestamp,
  })
  .meta({ id: "Idea" });
export type Idea = z.infer<typeof idea>;

export const ideaCreateRequest = z
  .strictObject({ text: ideaText, links: z.array(ideaLink).max(IDEA_LINKS_MAX).default([]) })
  .meta({ id: "IdeaCreateRequest" });
export type IdeaCreateRequest = z.infer<typeof ideaCreateRequest>;

export const ideaListQuery = z
  .strictObject({
    limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(IDEAS_PAGE_DEFAULT),
    cursor: cursor.optional(),
  })
  .meta({ id: "IdeaListQuery" });
export type IdeaListQuery = z.infer<typeof ideaListQuery>;

export const ideaPage = z
  .object({
    items: z.array(idea),
    next_cursor: cursor.nullable(),
    total: z.number().int().min(0).meta({ description: "Every idea the artist holds." }),
  })
  .meta({ id: "IdeaPage" });
export type IdeaPage = z.infer<typeof ideaPage>;

export const ideaParams = z.object({ idea_id: objectId });

export const ideaSongStarted = z.object({ song_id: objectId }).meta({ id: "IdeaSongStarted" });
export type IdeaSongStarted = z.infer<typeof ideaSongStarted>;

export const ideaPreview = z
  .object({
    id: objectId,
    text: z.string().max(IDEA_PREVIEW_MAX),
    source: ideaSource,
    created_at: timestamp,
  })
  .meta({ id: "IdeaPreview" });
export type IdeaPreview = z.infer<typeof ideaPreview>;

export const IDEAS_CARD_MAX = 3;

export const ideasCard = z
  .object({ count: z.number().int().min(0), recent: z.array(ideaPreview).max(IDEAS_CARD_MAX) })
  .meta({ id: "IdeasCard" });
export type IdeasCard = z.infer<typeof ideasCard>;

export const ideasEndpoints: RouteConfig[] = [
  endpoint({
    module: "ideas",
    method: "get",
    path: "/ideas",
    operationId: "listIdeas",
    summary: "My idea inbox, newest first",
    description: "Ordered by (created_at, id) descending, so paging never repeats or skips.",
    access: "verified",
    query: ideaListQuery,
    success: { 200: ok("A page of ideas.", ideaPage) },
  }),
  endpoint({
    module: "ideas",
    method: "post",
    path: "/ideas",
    operationId: "createIdea",
    summary: "Save an idea",
    description: "60 idea writes an hour.",
    access: "verified",
    body: { kind: "json", schema: ideaCreateRequest },
    success: { 201: created("The saved idea.", idea) },
    errors: { 409: ["idea_limit_reached"] },
    error_notes: { 409: "`idea_limit_reached`: the artist already holds 500 ideas." },
  }),
  endpoint({
    module: "ideas",
    method: "delete",
    path: "/ideas/{idea_id}",
    operationId: "deleteIdea",
    summary: "Delete an idea",
    description: "A song made from the idea is untouched.",
    access: "verified",
    params: ideaParams,
    success: { 204: noContent("The idea is deleted.") },
  }),
  endpoint({
    module: "ideas",
    method: "post",
    path: "/ideas/{idea_id}/song",
    operationId: "startSongFromIdea",
    summary: "Start a song from an idea",
    description:
      "The idea's first line (up to 120 characters) becomes the title and its text the brief's notes. 60 idea writes an hour.",
    access: "verified",
    params: ideaParams,
    success: { 201: created("The new song's id.", ideaSongStarted) },
    errors: { 409: ["idea_already_used"] },
    problem_extensions: { 409: { song_id: objectId } },
    error_notes: {
      409: "`idea_already_used` carries the living `song_id`; a deleted song doesn't count.",
    },
  }),
];
