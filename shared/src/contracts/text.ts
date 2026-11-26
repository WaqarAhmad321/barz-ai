import { z } from "zod";

const CARRIAGE_RETURNS = /\r\n?/g;
const WHITESPACE_RUN = /\s+/gu;
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u;
const LINE_BREAKS = new RegExp(LINE_BREAK.source, "gu");
const LINE_FEED = /\n/g;
const UNICODE_LINE_BREAKS = /[\u0085\u2028\u2029]/gu;
const CONTROL_CHARACTER = /[\p{Cc}]/u;
const LINE_FEED_AND_TAB = /[\n\t]/g;
const SPOOFING_CHARACTER = /[\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]/u;

export const TEXT_RULES_DESCRIPTION =
  "NFC-normalised and trimmed; lengths count Unicode code points. Control characters, bidirectional overrides and isolates (U+202A–U+202E, U+2066–U+2069) and invisible spacers (U+200B, U+2060, U+FEFF) are refused; zero-width joiners are allowed.";

export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export interface TextBounds {
  min?: number;
  max: number;
}

export function withCodePointLength(
  schema: z.ZodString,
  { min = 0, max }: TextBounds,
): z.ZodString {
  const checked = schema.refine((value) => codePointLength(value) <= max, {
    error: `Must be at most ${max} characters.`,
  });
  if (min === 0) {
    return checked.meta({ maxLength: max });
  }
  return checked
    .refine((value) => codePointLength(value) >= min, {
      error: min === 1 ? "Must not be empty." : `Must be at least ${min} characters.`,
    })
    .meta({ minLength: min, maxLength: max });
}

function refuseSpoofing(schema: z.ZodString, allowed: RegExp | null): z.ZodString {
  return schema
    .refine(
      (value) => !CONTROL_CHARACTER.test(allowed === null ? value : value.replace(allowed, "")),
      { error: "Must not contain control characters." },
    )
    .refine((value) => !SPOOFING_CHARACTER.test(value), {
      error: "Must not contain direction overrides or invisible characters.",
    });
}

export function lineText(bounds: TextBounds): z.ZodString {
  return withCodePointLength(
    refuseSpoofing(z.string().normalize("NFC").trim(), null).refine(
      (value) => !LINE_BREAK.test(value),
      { error: "Must be one line." },
    ),
    bounds,
  );
}

export function nameText(bounds: TextBounds): z.ZodString {
  return withCodePointLength(
    refuseSpoofing(
      z
        .string()
        .normalize("NFC")
        .trim()
        .overwrite((value) => value.replace(WHITESPACE_RUN, " ")),
      null,
    ),
    bounds,
  );
}

export interface MultiLineBounds extends TextBounds {
  max_line_breaks?: number;
}

export function multiLineText({ max_line_breaks, ...bounds }: MultiLineBounds): z.ZodString {
  const text = withCodePointLength(
    refuseSpoofing(
      z
        .string()
        .normalize("NFC")
        .overwrite((value) =>
          value.replace(CARRIAGE_RETURNS, "\n").replace(UNICODE_LINE_BREAKS, "\n"),
        )
        .trim(),
      LINE_FEED_AND_TAB,
    ),
    bounds,
  );
  if (max_line_breaks === undefined) {
    return text;
  }
  return text.refine((value) => (value.match(LINE_FEED)?.length ?? 0) <= max_line_breaks, {
    error: `Must have at most ${max_line_breaks} line breaks.`,
  });
}

export function singleLineVerbatim(bounds: TextBounds): z.ZodString {
  return withCodePointLength(
    refuseSpoofing(
      z
        .string()
        .normalize("NFC")
        .refine((value) => !LINE_BREAK.test(value), { error: "Must be one line." }),
      LINE_BREAKS,
    ),
    bounds,
  );
}

export function blankAsNull(schema: z.ZodString) {
  return schema.transform((value) => (value === "" ? null : value));
}

const COMMA_LIST_MAX_LENGTH = 1000;

export function commaList<Item extends z.ZodType<string, string>>(item: Item, max_items: number) {
  return z
    .string()
    .max(COMMA_LIST_MAX_LENGTH)
    .transform((value) => value.split(","))
    .pipe(
      z
        .array(item)
        .min(1)
        .max(max_items)
        .refine((items) => new Set(items).size === items.length, {
          error: "Must not repeat a value.",
        }),
    );
}

export function uniqueArray<Item extends z.ZodType>(
  item: Item,
  bounds: { min?: number; max: number },
) {
  return z
    .array(item)
    .min(bounds.min ?? 0)
    .max(bounds.max)
    .refine((items) => new Set(items).size === items.length, {
      error: "Must not repeat a value.",
    });
}

export const queryBoolean = z
  .stringbool({ truthy: ["true"], falsy: ["false"] })
  .meta({ description: "`true` or `false`." });
