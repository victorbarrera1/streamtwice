#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BUILTIN_CLIENT_NAMES } from "../core/clients.js";
import type { Scenario } from "../core/types.js";
import { runCase } from "./engine.js";
import { minimizeFailure, type Minimized } from "./minimize.js";
import { describeFault, formatHuman } from "./report.js";
import { BUILTIN_SCENARIOS, ScenarioError, builtinScenario, parseScenario } from "./scenarios.js";
import { VERSION } from "./version.js";

const log = (line: string) => process.stderr.write(`[streamtwice-mcp] ${line}\n`);

const runStreamCaseInput = {
  scenario: z
    .string()
    .optional()
    .describe(`Built-in scenario name (default "reconnect"). One of: ${Object.keys(BUILTIN_SCENARIOS).join(", ")}`),
  config: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Inline scenario object (schemaVersion 1), used instead of a built-in scenario"),
  cutAfter: z.number().int().min(1).optional().describe("Cut the first connection after this event number"),
  clients: z
    .array(z.enum(BUILTIN_CLIENT_NAMES as [string, ...string[]]))
    .min(1)
    .optional()
    .describe('Clients to judge (default ["buggy", "fixed"])'),
  minimize: z.boolean().optional().describe("Find the shortest verified reproduction for each failing client"),
  includeTimeline: z.boolean().optional().describe("Include the full event timeline of each client"),
};

function resolveScenario(args: { scenario?: string | undefined; config?: Record<string, unknown> | undefined; cutAfter?: number | undefined }): Scenario {
  if (args.config && args.scenario) throw new ScenarioError("Use either scenario or config, not both");
  if (args.config) {
    const parsed = parseScenario(args.config);
    return args.cutAfter === undefined ? parsed : parseScenario({ ...parsed, fault: { ...parsed.fault, cutAfter: args.cutAfter } });
  }
  return builtinScenario(args.scenario ?? "reconnect", args.cutAfter);
}

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: "streamtwice", version: VERSION });

  server.registerTool(
    "run_stream_case",
    {
      title: "Run a streaming chat reconnect case",
      description:
        "Runs a scripted SSE chat against local chat clients, cuts the connection where asked, and judges each client on visible text, message count, action counter and loading state. Everything runs on 127.0.0.1; no model APIs are called.",
      inputSchema: runStreamCaseInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      let scenario: Scenario;
      try {
        scenario = resolveScenario(args);
      } catch (error) {
        if (error instanceof ScenarioError) return { isError: true, content: [{ type: "text", text: error.message }] };
        throw error;
      }
      const result = await runCase({ scenario, clients: args.clients ?? ["buggy", "fixed"], log });
      const minimized: Minimized[] = [];
      if (args.minimize) {
        for (const r of result.results.filter((x) => x.verdict === "fail")) {
          const m = await minimizeFailure({ scenario, client: r.client });
          if (m) minimized.push(m);
        }
      }
      const results = args.includeTimeline ? result.results : result.results.map(({ timeline: _t, ...rest }) => rest);
      return {
        content: [{ type: "text", text: formatHuman(result, minimized) }],
        structuredContent: { ...result, results, minimized } as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "list_scenarios",
    {
      title: "List built-in scenarios",
      description: "Lists the built-in streaming scenarios and chat clients StreamTwice can run.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const scenarios = Object.values(BUILTIN_SCENARIOS).map((s) => ({
        name: s.name,
        events: s.events.length,
        fault: describeFault(s),
        description: s.description ?? "",
      }));
      return {
        content: [{ type: "text", text: scenarios.map((s) => `${s.name}: ${s.description}`).join("\n") }],
        structuredContent: { schemaVersion: 1, scenarios, clients: [...BUILTIN_CLIENT_NAMES] },
      };
    },
  );

  return server;
}

export async function startStdio(): Promise<void> {
  const server = createMcpServer();
  await server.connect(new StdioServerTransport());
  log(`ready (version ${VERSION}, stdio)`);
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  startStdio().catch((error: unknown) => {
    log(`fatal: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    process.exit(4);
  });
}
