import Anthropic from "@anthropic-ai/sdk";
import { BetaMessageStream } from "@anthropic-ai/sdk/lib/BetaMessageStream";
import type { AiModel } from "../../config.js";
import type { AiCallOptions, AiClient, AiPromptKind, AiRequest } from "./ai.js";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaUsage = Anthropic.Beta.Messages.BetaUsage;
type RawEvent = Anthropic.Beta.Messages.BetaRawMessageStreamEvent;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

export const STUB_TRIGGERS = {
  timeout: "[[fail:timeout]]",
  overload: "[[fail:overload]]",
  midStreamOverload: "[[fail:midstream-overload]]",
  refusal: "[[fail:refusal]]",
  invalid: "[[fail:invalid]]",
  largeUsage: "[[usage:large]]",
  tool: "[[tool]]",
  slow: "[[slow]]",
} as const;

// Each answer to a prompt with the slow trigger takes this long, so a browser can watch stages.
const SLOW_ANSWER_MS = 700;
const SMALL_USAGE = { input: 1_200, output: 300 };
const LARGE_USAGE = { input: 400_000, output: 60_000 };
const OVERLOAD_RETRY_AFTER_SECONDS = "30";
const EXCERPT_CHARACTERS = 80;
const DELTA_CHUNKS = 3;
const MAX_STRING_LENGTH_DEFAULT = 60;
const MAX_DEPTH = 12;
const STUB_TIMESTAMP = "2026-01-01T00:00:00.000Z";

function textOf(message: MessageParam | undefined): string {
  const content = message?.content;
  if (content === undefined) {
    return "";
  }
  if (typeof content === "string") {
    return content;
  }
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

function lastUserText(request: AiRequest): string {
  const messages: readonly MessageParam[] = request.messages;
  return textOf(messages.findLast((message) => message.role === "user"));
}

type JsonSchema = Readonly<Record<string, unknown>>;

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The SDK moves limits the API doesn't enforce into the description ("{maxLength: 40}"), where
// the model reads them; the stub reads them there too.
function numberField(schema: JsonSchema, name: string): number | undefined {
  const value = schema[name];
  if (typeof value === "number") {
    return value;
  }
  const description = typeof schema.description === "string" ? schema.description : "";
  const hint = new RegExp(`\\b${name}: (-?\\d+(?:\\.\\d+)?)`, "u").exec(description)?.[1];
  return hint === undefined ? undefined : Number(hint);
}

function resolveRef(root: JsonSchema, schema: JsonSchema): JsonSchema {
  const ref = schema.$ref;
  if (typeof ref !== "string") {
    return schema;
  }
  const [, section, name] = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref) ?? [];
  const defs = section === undefined ? undefined : root[section];
  const target = isSchema(defs) && name !== undefined ? defs[name] : undefined;
  return isSchema(target) ? target : {};
}

function stringFor(schema: JsonSchema, label: string): string {
  if (schema.format === "date-time") {
    return STUB_TIMESTAMP;
  }
  const min = numberField(schema, "minLength") ?? 1;
  const max = numberField(schema, "maxLength") ?? Math.max(min, MAX_STRING_LENGTH_DEFAULT);
  let text = label;
  while (text.length < min) {
    text = `${text} ${label}`;
  }
  return text.slice(0, Math.max(min, Math.min(max, text.length)));
}

function numberFor(schema: JsonSchema, integer: boolean): number {
  const min = numberField(schema, "minimum") ?? numberField(schema, "exclusiveMinimum");
  const max = numberField(schema, "maximum") ?? numberField(schema, "exclusiveMaximum");
  let value = min ?? Math.min(1, max ?? 1);
  if (schema.exclusiveMinimum !== undefined && value === schema.exclusiveMinimum) {
    value += integer ? 1 : 0.5;
  }
  return integer ? Math.ceil(value) : value;
}

function typeOf(schema: JsonSchema): string | undefined {
  const type = schema.type;
  if (typeof type === "string") {
    return type;
  }
  if (Array.isArray(type)) {
    const first = type.find(
      (entry): entry is string => typeof entry === "string" && entry !== "null",
    );
    return first ?? "null";
  }
  if (isSchema(schema.properties)) {
    return "object";
  }
  return undefined;
}

// A deterministic value that satisfies the request's output schema, labelled by the prompt kind.
export function exampleFor(root: JsonSchema, input: JsonSchema, label: string, depth = 0): unknown {
  const schema = resolveRef(root, input);
  if (depth > MAX_DEPTH) {
    return null;
  }
  if ("const" in schema) {
    return schema.const;
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum[0] ?? null;
  }
  for (const union of ["anyOf", "oneOf"] as const) {
    const options = schema[union];
    if (Array.isArray(options)) {
      const option = options.find(
        (candidate): candidate is JsonSchema => isSchema(candidate) && candidate.type !== "null",
      );
      return option === undefined ? null : exampleFor(root, option, label, depth + 1);
    }
  }
  switch (typeOf(schema)) {
    case "object": {
      const properties = isSchema(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required)
        ? schema.required.filter((key): key is string => typeof key === "string")
        : Object.keys(properties);
      return Object.fromEntries(
        required.map((key) => {
          const property = properties[key];
          return [
            key,
            exampleFor(root, isSchema(property) ? property : {}, `${label} ${key}`, depth + 1),
          ];
        }),
      );
    }
    case "array": {
      const min = numberField(schema, "minItems") ?? 1;
      const max = numberField(schema, "maxItems") ?? Math.max(min, 1);
      const count = Math.min(Math.max(min, 1), max);
      const items = isSchema(schema.items) ? schema.items : {};
      return Array.from({ length: count }, (_value, index) =>
        exampleFor(root, items, `${label} ${String(index + 1)}`, depth + 1),
      );
    }
    case "string":
      return stringFor(schema, label);
    case "integer":
      return numberFor(schema, true);
    case "number":
      return numberFor(schema, false);
    case "boolean":
      return false;
    default:
      return null;
  }
}

function replyText(request: AiRequest, kind: AiPromptKind, prompt: string): string {
  const format = request.output_config?.format ?? null;
  if (prompt.includes(STUB_TRIGGERS.invalid)) {
    return format === null ? "" : `{"stub": "invalid output`;
  }
  if (format !== null) {
    const schema: JsonSchema = format.schema;
    return JSON.stringify(exampleFor(schema, schema, `Stub ${kind}`));
  }
  const excerpt = prompt.replaceAll(/\s+/g, " ").trim().slice(0, EXCERPT_CHARACTERS);
  return kind === "chat"
    ? `Stub co-writer reply. Working from your lines: "${excerpt}". Try a tighter internal rhyme on the second bar.`
    : `Stub ${kind} reply.`;
}

function usageOf(prompt: string): BetaUsage {
  const size = prompt.includes(STUB_TRIGGERS.largeUsage) ? LARGE_USAGE : SMALL_USAGE;
  return {
    input_tokens: size.input,
    output_tokens: size.output,
    cache_creation: null,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    fallback_credit: null,
    inference_geo: null,
    iterations: null,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: "standard",
    speed: null,
  };
}

function splitText(text: string): string[] {
  if (text === "") {
    return [];
  }
  const size = Math.ceil(text.length / DELTA_CHUNKS);
  return Array.from({ length: Math.ceil(text.length / size) }, (_value, index) =>
    text.slice(index * size, (index + 1) * size),
  );
}

interface StubToolCall {
  id: string;
  name: string;
  input: unknown;
}

// With the tool trigger, the stub calls the request's first tool with an input that fits its schema.
function toolCallFor(request: AiRequest, prompt: string, id: string): StubToolCall | null {
  if (!prompt.includes(STUB_TRIGGERS.tool)) {
    return null;
  }
  for (const tool of request.tools ?? []) {
    if ("input_schema" in tool && isSchema(tool.input_schema)) {
      const schema: JsonSchema = tool.input_schema;
      return {
        id: `toolu_${id}`,
        name: tool.name,
        input: exampleFor(schema, schema, `Stub ${tool.name}`),
      };
    }
  }
  return null;
}

function toolEvents(call: StubToolCall, index: number): RawEvent[] {
  return [
    {
      type: "content_block_start",
      index,
      content_block: { type: "tool_use", id: call.id, name: call.name, input: {} },
    },
    {
      type: "content_block_delta",
      index,
      delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) },
    },
    { type: "content_block_stop", index },
  ];
}

function eventsFor(
  model: AiModel,
  id: string,
  prompt: string,
  text: string,
  toolCall: StubToolCall | null,
): RawEvent[] {
  const usage = usageOf(prompt);
  const refused = prompt.includes(STUB_TRIGGERS.refusal);
  const start: BetaMessage = {
    id,
    type: "message",
    role: "assistant",
    model,
    content: [],
    container: null,
    context_management: null,
    diagnostics: null,
    stop_details: null,
    stop_reason: null,
    stop_sequence: null,
    usage: { ...usage, output_tokens: 1 },
  };
  const events: RawEvent[] = [
    { type: "message_start", message: start },
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "", signature: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "signature_delta", signature: "stub" },
    },
    { type: "content_block_stop", index: 0 },
  ];
  if (!refused) {
    events.push({
      type: "content_block_start",
      index: 1,
      content_block: { type: "text", text: "", citations: null },
    });
    for (const chunk of splitText(text)) {
      events.push({
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: chunk },
      });
    }
    events.push({ type: "content_block_stop", index: 1 });
    if (toolCall !== null) {
      events.push(...toolEvents(toolCall, 2));
    }
  }
  const stopReason = refused ? "refusal" : toolCall === null ? "end_turn" : "tool_use";
  events.push(
    {
      type: "message_delta",
      context_management: null,
      delta: {
        container: null,
        stop_reason: stopReason,
        stop_sequence: null,
        stop_details: refused
          ? {
              type: "refusal",
              category: null,
              explanation: "The stub declined this request on purpose.",
              fallback_credit_token: null,
              fallback_has_prefill_claim: null,
              recommended_model: null,
            }
          : null,
      },
      usage: {
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        fallback_credit: null,
        iterations: null,
        output_tokens_details: null,
        server_tool_use: null,
      },
    },
    { type: "message_stop" },
  );
  return events;
}

function failureFor(prompt: string): Error | null {
  if (prompt.includes(STUB_TRIGGERS.timeout)) {
    return new Anthropic.APIConnectionTimeoutError();
  }
  if (prompt.includes(STUB_TRIGGERS.overload)) {
    return Anthropic.APIError.generate(
      529,
      { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
      "Overloaded",
      new Headers({ "retry-after": OVERLOAD_RETRY_AFTER_SECONDS }),
    );
  }
  return null;
}

// What the SDK throws for an SSE `error` event: a plain APIError with no status.
function midStreamOverload(): Error {
  return new Anthropic.APIError(
    undefined,
    { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
    undefined,
    new Headers(),
    "overloaded_error",
  );
}

function deliveredEvents(
  events: readonly RawEvent[],
  failsMidStream: boolean,
): readonly RawEvent[] {
  if (!failsMidStream) {
    return events;
  }
  const firstText = events.findIndex(
    (event) => event.type === "content_block_delta" && event.delta.type === "text_delta",
  );
  return events.slice(0, firstText + 1);
}

// Pull-based, so every event before a mid-stream failure reaches the reader before the error.
function toReadable(events: readonly RawEvent[], prompt: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const failure = failureFor(prompt);
  const failsMidStream = prompt.includes(STUB_TRIGGERS.midStreamOverload);
  const delivered = deliveredEvents(events, failsMidStream);
  const delayMs = prompt.includes(STUB_TRIGGERS.slow) ? SLOW_ANSWER_MS : 0;
  let next = 0;
  let waited = delayMs === 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!waited) {
        waited = true;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (failure !== null) {
        controller.error(failure);
        return;
      }
      const event = delivered[next];
      next += 1;
      if (event !== undefined) {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      } else if (failsMidStream) {
        controller.error(midStreamOverload());
      } else {
        controller.close();
      }
    },
  });
}

// The AI_PROVIDER=stub client: the SDK's own stream type, fed with canned raw events, so the ai
// module runs the same code against it as against Claude. Refused in production by config.
// `scripted` lets test fakes choose the text of one answer; the timeout and overload triggers
// still apply.
export function createStubAiClient(
  model: AiModel,
  scripted: (kind: AiPromptKind) => string | undefined = () => undefined,
): AiClient {
  let counter = 0;
  return {
    provider: "stub",
    model,
    available: true,
    stream(request: AiRequest, options: AiCallOptions) {
      counter += 1;
      const prompt = lastUserText(request);
      const id = `msg_stub_${options.kind}_${String(counter).padStart(6, "0")}`;
      const text = scripted(options.kind) ?? replyText(request, options.kind, prompt);
      const events = eventsFor(model, id, prompt, text, toolCallFor(request, prompt, id));
      const stream = BetaMessageStream.fromReadableStream(toReadable(events, prompt));
      options.signal?.addEventListener(
        "abort",
        () => {
          stream.abort();
        },
        { once: true },
      );
      return stream;
    },
  };
}
