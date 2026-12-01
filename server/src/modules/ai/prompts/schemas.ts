import { REPORT_ITEM_KINDS, SECTION_TYPES } from "@barz/shared";
import { z } from "zod";

const LABEL_MAX = 60;
const LINE_MAX = 300;
const LINES_MAX = 16;
const EXPLANATION_MAX = 600;
const TITLE_MAX = 120;
const CONCEPT_MAX = 400;
const NOTE_MAX = 120;
const SUMMARY_MAX = 1200;
const ITEM_MAX = 240;
const ITEMS_MAX = 20;
const RHYME_MAX = 40;
const RHYMES_MAX = 30;
const DIRECTIONS_MAX = 8;

// The API strips length and range limits from the schema it enforces, so every bound here is
// checked again when the output is parsed.
const label = z.string().min(1).max(LABEL_MAX).describe("A short name for the direction's angle");
const explanation = z.string().max(EXPLANATION_MAX).describe("One or two plain-English sentences");
const lines = z
  .array(z.string().min(1).max(LINE_MAX))
  .min(1)
  .max(LINES_MAX)
  .describe("One bar per entry, in order");

export const linesOutput = z.strictObject({
  directions: z.array(z.strictObject({ label, lines, explanation })).min(1).max(DIRECTIONS_MAX),
});
export type LinesOutput = z.infer<typeof linesOutput>;

export const titlesOutput = z.strictObject({
  directions: z
    .array(z.strictObject({ label, title: z.string().min(1).max(TITLE_MAX), explanation }))
    .min(1)
    .max(DIRECTIONS_MAX),
});
export type TitlesOutput = z.infer<typeof titlesOutput>;

const conceptField = z.string().min(1).max(CONCEPT_MAX);
export const conceptOutput = z.strictObject({
  directions: z
    .array(
      z.strictObject({
        label,
        concept: z.strictObject({
          logline: conceptField,
          angle: conceptField,
          emotional_arc: conceptField,
          point_of_view: conceptField,
          imagery: conceptField,
        }),
        explanation,
      }),
    )
    .min(1)
    .max(DIRECTIONS_MAX),
});
export type ConceptOutput = z.infer<typeof conceptOutput>;

export const structureOutput = z.strictObject({
  directions: z
    .array(
      z.strictObject({
        label,
        sections: z
          .array(
            z.strictObject({
              type: z.enum(SECTION_TYPES),
              label: z.string().max(40),
              bar_count: z.number().int().min(0).max(64),
              energy_note: z.string().max(NOTE_MAX),
            }),
          )
          .min(1)
          .max(16),
        explanation,
      }),
    )
    .min(1)
    .max(DIRECTIONS_MAX),
});
export type StructureOutput = z.infer<typeof structureOutput>;

export const feedbackOutput = z.strictObject({
  summary: z.string().min(1).max(SUMMARY_MAX),
  items: z
    .array(
      z.strictObject({
        kind: z.enum(REPORT_ITEM_KINDS),
        bars: z.array(z.string()).max(LINES_MAX).describe("Bar refs such as B4"),
        text: z.string().min(1).max(ITEM_MAX),
        rewrite_lines: z
          .array(z.string().min(1).max(LINE_MAX))
          .max(LINES_MAX)
          .nullable()
          .describe("New wording for exactly the bars named, or null"),
      }),
    )
    .max(ITEMS_MAX),
});
export type FeedbackOutput = z.infer<typeof feedbackOutput>;

export const rhymesOutput = z.strictObject({
  candidates: z.array(z.strictObject({ text: z.string().min(1).max(RHYME_MAX) })).max(RHYMES_MAX),
});
export type RhymesOutput = z.infer<typeof rhymesOutput>;

// New-section kinds come first: they need no references, so the stub's minimal input is valid.
export const PROPOSE_KINDS = ["hook", "chorus", "bridge", "continue", "rewrite"] as const;

export const proposeLyricsInput = z.strictObject({
  kind: z.enum(PROPOSE_KINDS),
  bars: z
    .array(z.string())
    .max(LINES_MAX)
    .optional()
    .describe("For rewrite: the bar refs replaced, contiguous, such as B4"),
  after: z.string().optional().describe("For continue: the bar ref the new bars follow"),
  section: z
    .string()
    .optional()
    .describe(
      "The section ref: where continue writes, or the section a new hook, chorus or bridge follows",
    ),
  directions: z.array(z.strictObject({ label, lines, explanation })).min(1).max(3),
});
export type ProposeLyricsInput = z.infer<typeof proposeLyricsInput>;

export const chatSummaryOutput = z.strictObject({
  summary_text: z.string().min(1).max(2500),
  decisions: z.array(z.string().max(200)).max(10),
  rejected: z.array(z.string().max(200)).max(10),
  open_threads: z.array(z.string().max(200)).max(5),
});
export type ChatSummaryOutput = z.infer<typeof chatSummaryOutput>;
