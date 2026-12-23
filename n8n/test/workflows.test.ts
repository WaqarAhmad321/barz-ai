import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const WORKFLOWS_DIR = join(import.meta.dirname, "..", "workflows");

interface Node {
  name: string;
  type: string;
  onError?: string;
  parameters: {
    url?: string;
    jsonBody?: string;
    headerParameters?: { parameters: { value: string }[] };
    assignments?: { assignments: { name: string; value: string }[] };
    conditions?: { conditions: { leftValue: string }[] };
  };
}
interface Workflow {
  id: string;
  name: string;
  active: boolean;
  nodes: Node[];
  connections: Record<string, { main: { node: string }[][] }>;
}

function isWorkflow(value: unknown): value is Workflow {
  return (
    typeof value === "object" &&
    value !== null &&
    "nodes" in value &&
    Array.isArray(value.nodes) &&
    "connections" in value
  );
}

function load(file: string): { raw: string; workflow: Workflow } {
  const raw = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
  const workflow: unknown = JSON.parse(raw);
  if (!isWorkflow(workflow)) {
    throw new Error(`${file} is not a workflow`);
  }
  return { raw, workflow };
}

function nodeNamed(workflow: Workflow, name: string): Node {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  if (node === undefined) {
    throw new Error(`No node named ${name}`);
  }
  return node;
}

function targets(workflow: Workflow, from: string, output: number): string[] {
  return (workflow.connections[from]?.main[output] ?? []).map((link) => link.node);
}

function httpNodes(workflow: Workflow): Node[] {
  return workflow.nodes.filter((node) => node.type === "n8n-nodes-base.httpRequest");
}

function headerValues(node: Node): string[] {
  return (node.parameters.headerParameters?.parameters ?? []).map((header) => header.value);
}

const files = readdirSync(WORKFLOWS_DIR).filter((file) => file.endsWith(".json"));

describe("n8n workflow files", () => {
  it("ships exactly the inbound, events and agent-reply workflows", () => {
    expect(files.sort()).toEqual(["chatwoot-agent.json", "events.json", "inbound.json"]);
  });

  describe.each(files)("%s", (file) => {
    const { raw, workflow } = load(file);

    it("is active, has a stable id and uses only core nodes", () => {
      expect(workflow.active).toBe(true);
      expect(workflow.id).toMatch(/^[A-Za-z0-9]{16}$/);
      for (const node of workflow.nodes) {
        expect(node.type).toMatch(/^n8n-nodes-base\./);
      }
    });

    it("connects only nodes that exist", () => {
      const names = new Set(workflow.nodes.map((node) => node.name));
      for (const [from, outputs] of Object.entries(workflow.connections)) {
        expect(names.has(from)).toBe(true);
        for (const link of outputs.main.flat()) {
          expect(names.has(link.node)).toBe(true);
        }
      }
    });

    it("reads every URL and header value from the environment", () => {
      for (const node of httpNodes(workflow)) {
        expect(node.parameters.url).toMatch(/\{\{ \$env\.(BARZ_URL|WAHA_URL|CHATWOOT_URL) \}\}/);
        for (const value of headerValues(node)) {
          expect(value).toMatch(/^=\{\{ \$env\.[A-Z_]+ \}\}$/);
        }
      }
    });

    it("holds no secret-looking literal", () => {
      expect(raw).not.toMatch(/sk-[A-Za-z0-9]{10,}/);
      expect(raw).not.toMatch(/\b[0-9a-f]{32,}\b/i);
      expect(raw).not.toMatch(/"credentials"/);
      expect(raw).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)[\w.-]+\.[a-z]{2,}/i);
    });
  });

  describe("inbound.json", () => {
    const { workflow } = load("inbound.json");

    it("runs the documented chain", () => {
      expect(workflow.nodes.map((node) => node.name)).toEqual([
        "WAHA Webhook",
        "Drop groups, status and own messages",
        "Hidden number id?",
        "Resolve LID",
        "Build request",
        "Call BARZ",
        "Has reply",
        "Send reply",
        "Has forward",
        "Forward to owner",
        "First delivery only",
        "Chatwoot on?",
        "Find contact",
        "Find conversation",
        "Read conversation",
        "Show message",
        "Was resolved?",
        "Unassign agent",
        "Clear human label",
        "Human took over?",
        "Show reply?",
        "Show bot reply",
        "Note failure?",
        "Note failed reply",
        "Needs label?",
        "Label sender",
        "Allowed sender?",
        "Asks for a human?",
        "Mark for a human",
        "Alert the team",
        "Tell the customer",
        "Show handover",
      ]);
      expect(targets(workflow, "WAHA Webhook", 0)).toEqual([
        "Drop groups, status and own messages",
      ]);
      expect(targets(workflow, "Hidden number id?", 0)).toEqual(["Resolve LID"]);
      expect(targets(workflow, "Hidden number id?", 1)).toEqual(["Build request"]);
      expect(targets(workflow, "Resolve LID", 0)).toEqual(["Build request"]);
      expect(targets(workflow, "Build request", 0)).toEqual(["Allowed sender?"]);
      expect(targets(workflow, "Allowed sender?", 0)).toEqual(["First delivery only"]);
      expect(targets(workflow, "Allowed sender?", 1)).toEqual([]);
      expect(targets(workflow, "First delivery only", 0)).toEqual(["Chatwoot on?"]);
      expect(targets(workflow, "Call BARZ", 0)).toEqual([
        "Has reply",
        "Has forward",
        "Needs label?",
      ]);
      expect(targets(workflow, "Has reply", 0)).toEqual(["Send reply"]);
      expect(targets(workflow, "Has forward", 0)).toEqual(["Forward to owner"]);
    });

    it("reads the phone number behind a hidden id, from the lookup or the message itself", () => {
      const sender = (lookup: object, payload: object) => {
        const fields =
          nodeNamed(workflow, "Build request").parameters.assignments?.assignments ?? [];
        const expression = fields.find(({ name }) => name === "source_id")?.value ?? "";
        const webhook = () => ({ first: () => ({ json: { body: { payload } } }) });
        const result: unknown = runInNewContext(expression.slice(3, -2), {
          $json: lookup,
          $: webhook,
        });
        return result;
      };
      const alt = (remoteJidAlt: string) => ({ _data: { key: { remoteJidAlt } } });
      const phoneJid = "923001234567@s.whatsapp.net";

      expect(sender({ pn: "923001234567@c.us" }, { from: "111@lid" })).toBe("923001234567");
      expect(sender({ error: {} }, { from: "111@lid", ...alt(phoneJid) })).toBe("923001234567");
      expect(sender({}, { from: "923001234567@c.us", ...alt("111@lid") })).toBe("923001234567");
      expect(sender({ error: {} }, { from: "111@lid" })).toBe("lid-111");
    });

    it("works without Chatwoot, and shows a message there before the bot runs", () => {
      expect(targets(workflow, "Chatwoot on?", 0)).toEqual(["Find contact"]);
      expect(targets(workflow, "Chatwoot on?", 1)).toEqual(["Call BARZ"]);
      expect(targets(workflow, "Read conversation", 0)).toEqual(["Show message"]);
      expect(targets(workflow, "Show message", 0)).toEqual(["Was resolved?"]);
      for (const name of ["Chatwoot on?", "Show reply?", "Note failure?", "Needs label?"]) {
        expect(JSON.stringify(nodeNamed(workflow, name).parameters)).toContain(
          "!!$env.CHATWOOT_API_TOKEN",
        );
      }
    });

    it("stops the bot during a takeover and hands back after a resolve", () => {
      expect(targets(workflow, "Was resolved?", 0)).toEqual(["Unassign agent"]);
      expect(targets(workflow, "Clear human label", 0)).toEqual(["Asks for a human?"]);
      expect(targets(workflow, "Was resolved?", 1)).toEqual(["Human took over?"]);
      expect(targets(workflow, "Human took over?", 0)).toEqual([]);
      expect(targets(workflow, "Human took over?", 1)).toEqual(["Asks for a human?"]);
    });

    it("hands the chat to the team when the customer asks for a human", () => {
      expect(targets(workflow, "Asks for a human?", 0)).toEqual(["Mark for a human"]);
      expect(targets(workflow, "Asks for a human?", 1)).toEqual(["Call BARZ"]);
      expect(targets(workflow, "Mark for a human", 0)).toEqual(["Alert the team"]);
      expect(targets(workflow, "Alert the team", 0)).toEqual(["Tell the customer"]);
      expect(targets(workflow, "Tell the customer", 0)).toEqual(["Show handover"]);

      const { conditions } = nodeNamed(workflow, "Asks for a human?").parameters;
      const expression = conditions?.conditions[0]?.leftValue ?? "";
      const asks = (text: string, conversation: object = { id: 1 }) => {
        const json: Record<string, object> = {
          "Find conversation": conversation,
          "Build request": { text },
        };
        const result: unknown = runInNewContext(expression.slice(3, -2), {
          $: (name: string) => ({ first: () => ({ json: json[name] }) }),
        });
        return result;
      };
      for (const text of [
        "agent",
        " Agent! ",
        "human",
        "mujhe agent se baat karni hai",
        "insan chahiye",
        "I want to talk to a human",
      ]) {
        expect(asks(text), text).toBe(true);
      }
      for (const text of [
        "",
        "help",
        "list",
        "Salam barz",
        "idea mujhe agent se baat karni hai",
        "add Shehar: I need a human touch",
        "Shehar mein ye bar daal do: insan akela hai",
      ]) {
        expect(asks(text), text).toBe(false);
      }
      expect(asks("agent", { error: {} })).toBe(false);
    });

    it("keeps answering when Chatwoot is down", () => {
      for (const node of httpNodes(workflow)) {
        if (node.parameters.url?.includes("CHATWOOT_URL")) {
          expect(node.onError).toBe("continueRegularOutput");
        }
      }
    });

    it("posts bot replies as the bot, so they are never taken for an agent's", () => {
      expect(headerValues(nodeNamed(workflow, "Show bot reply"))).toEqual([
        "={{ $env.CHATWOOT_BOT_TOKEN }}",
      ]);
    });

    it("sends nothing when BARZ answers 429 or 5xx", () => {
      const call = nodeNamed(workflow, "Call BARZ");
      expect(call.onError).toBe("continueErrorOutput");
      expect(targets(workflow, "Call BARZ", 1)).toEqual([]);
    });

    it("posts the strict body with the integration token", () => {
      const call = nodeNamed(workflow, "Call BARZ");
      expect(call.parameters.url).toBe(
        "={{ $env.BARZ_URL }}/api/v1/integrations/whatsapp/messages",
      );
      expect(call.parameters.jsonBody).toContain(
        "{ message_id: $('Build request').first().json.message_id, from: $('Build request').first().json.from, text: $('Build request').first().json.text, media: $('Build request').first().json.media }",
      );
      expect(headerValues(call)).toEqual(["={{ $env.INTEGRATION_TOKEN }}"]);
    });
  });

  describe("events.json", () => {
    const { workflow } = load("events.json");

    it("checks the token, then sends, and answers 401, 400, 200 or 502", () => {
      expect(workflow.nodes.map((node) => node.name)).toEqual([
        "BARZ Webhook",
        "Token matches",
        "Respond 401",
        "Phone and text present",
        "Respond 400",
        "Send event text",
        "Respond 200",
        "Respond 502",
        "Chatwoot on?",
        "Find contact",
        "Find conversation",
        "Show event text",
      ]);
      expect(targets(workflow, "Respond 200", 0)).toEqual(["Chatwoot on?"]);
      expect(targets(workflow, "Token matches", 0)).toEqual(["Phone and text present"]);
      expect(targets(workflow, "Token matches", 1)).toEqual(["Respond 401"]);
      expect(targets(workflow, "Phone and text present", 0)).toEqual(["Send event text"]);
      expect(targets(workflow, "Phone and text present", 1)).toEqual(["Respond 400"]);
      expect(targets(workflow, "Send event text", 0)).toEqual(["Respond 200"]);
      expect(targets(workflow, "Send event text", 1)).toEqual(["Respond 502"]);
      expect(JSON.stringify(nodeNamed(workflow, "Token matches").parameters)).toContain(
        "$env.N8N_EVENTS_TOKEN",
      );
    });
  });

  describe("chatwoot-agent.json", () => {
    const { workflow } = load("chatwoot-agent.json");

    it("sends only an agent's public reply, once, and checks the token first", () => {
      expect(targets(workflow, "Chatwoot Webhook", 0)).toEqual(["Token matches"]);
      expect(targets(workflow, "Token matches", 0)).toEqual(["Written by an agent"]);
      expect(targets(workflow, "Token matches", 1)).toEqual([]);
      expect(targets(workflow, "Written by an agent", 0)).toEqual(["First delivery only"]);
      expect(targets(workflow, "Written by an agent", 1)).toEqual([]);
      const guard = JSON.stringify(nodeNamed(workflow, "Written by an agent").parameters);
      expect(guard).toContain("message_type === 'outgoing'");
      expect(guard).toContain("private !== true");
      expect(guard).toContain("sender?.type === 'user'");
    });

    it("marks the chat as human once sent, and leaves a note when it is not", () => {
      expect(targets(workflow, "Has text", 0)).toEqual(["Send to WhatsApp"]);
      expect(targets(workflow, "Send to WhatsApp", 0)).toEqual(["Label as human"]);
      expect(targets(workflow, "Send to WhatsApp", 1)).toEqual(["Note not sent"]);
      expect(nodeNamed(workflow, "Note not sent").parameters.jsonBody).toContain("private: true");
    });
  });
});
