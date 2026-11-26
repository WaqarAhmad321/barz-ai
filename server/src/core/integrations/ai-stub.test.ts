import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createStubAiClient, exampleFor, STUB_TRIGGERS } from "./ai-stub.js";

const suggestions = z.strictObject({
  options: z
    .array(
      z.strictObject({
        lines: z.array(z.string().min(3).max(40)).min(2),
        score: z.int().min(1).max(5),
      }),
    )
    .min(1)
    .max(3),
  kind: z.enum(["rewrite", "punchline"]),
  note: z.string().nullable(),
});

describe("the AI stub", () => {
  it("makes output that passes the request's schema", () => {
    const schema = z.toJSONSchema(suggestions);
    expect(suggestions.safeParse(exampleFor(schema, schema, "Stub rewrite")).success).toBe(true);
  });

  it("streams a structured answer through the SDK's own stream type", async () => {
    const client = createStubAiClient("claude-sonnet-5-5");
    const stream = client.stream(
      {
        max_tokens: 1_000,
        messages: [{ role: "user", content: "rewrite bar 2" }],
        output_config: { format: { type: "json_schema", schema: z.toJSONSchema(suggestions) } },
      },
      { kind: "rewrite" },
    );
    const message = await stream.finalMessage();
    expect(message.stop_reason).toBe("end_turn");
    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
    expect(suggestions.safeParse(JSON.parse(text.join(""))).success).toBe(true);
  });

  it("quotes the artist's words in a chat reply and honours the triggers", async () => {
    const client = createStubAiClient("claude-sonnet-5-5");
    const ask = (content: string) =>
      client
        .stream({ max_tokens: 1_000, messages: [{ role: "user", content }] }, { kind: "chat" })
        .finalMessage();
    const reply = await ask("Dil ki baat, raat ki raat");
    expect(JSON.stringify(reply.content)).toContain("Dil ki baat");
    expect((await ask(`no ${STUB_TRIGGERS.refusal}`)).stop_reason).toBe("refusal");
    expect((await ask(`big ${STUB_TRIGGERS.largeUsage}`)).usage.input_tokens).toBeGreaterThan(
      100_000,
    );
    await expect(ask(`slow ${STUB_TRIGGERS.timeout}`)).rejects.toThrow();
  });

  it("fails after the first text arrives with the error the SDK throws for an error event", async () => {
    const client = createStubAiClient("claude-sonnet-5-5");
    const stream = client.stream(
      {
        max_tokens: 1_000,
        messages: [{ role: "user", content: `bars ${STUB_TRIGGERS.midStreamOverload}` }],
      },
      { kind: "chat" },
    );
    const received: string[] = [];
    stream.on("text", (text) => received.push(text));
    await expect(stream.finalMessage()).rejects.toMatchObject({
      status: undefined,
      type: "overloaded_error",
    });
    expect(received.length).toBeGreaterThan(0);
  });
});
