import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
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
  it("ships exactly the inbound and events workflows", () => {
    expect(files.sort()).toEqual(["events.json", "inbound.json"]);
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
        expect(node.parameters.url).toMatch(/\{\{ \$env\.(BARZ_URL|WAHA_URL) \}\}/);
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
      ]);
      expect(targets(workflow, "WAHA Webhook", 0)).toEqual([
        "Drop groups, status and own messages",
      ]);
      expect(targets(workflow, "Hidden number id?", 0)).toEqual(["Resolve LID"]);
      expect(targets(workflow, "Hidden number id?", 1)).toEqual(["Build request"]);
      expect(targets(workflow, "Resolve LID", 0)).toEqual(["Build request"]);
      expect(targets(workflow, "Build request", 0)).toEqual(["Call BARZ"]);
      expect(targets(workflow, "Call BARZ", 0)).toEqual(["Has reply", "Has forward"]);
      expect(targets(workflow, "Has reply", 0)).toEqual(["Send reply"]);
      expect(targets(workflow, "Has forward", 0)).toEqual(["Forward to owner"]);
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
        "{ message_id: $json.message_id, from: $json.from, text: $json.text, media: $json.media }",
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
      ]);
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
});
