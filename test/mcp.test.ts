import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../src/node/mcp.js";

async function connect() {
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return { client, close: () => Promise.all([client.close(), server.close()]) };
}

afterEach(() => vi.restoreAllMocks());

type Row = { client: string; verdict: string; serverCounter: number; timeline?: unknown[] };

describe("MCP server", () => {
  it("lists both tools with an input schema for run_stream_case", async () => {
    const { client, close } = await connect();
    const { tools } = await client.listTools();
    const run = tools.find((t) => t.name === "run_stream_case")!;
    expect(tools.map((t) => t.name).sort()).toEqual(["list_scenarios", "run_stream_case"]);
    expect(Object.keys(run.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(["scenario", "config", "cutAfter", "clients", "minimize"]),
    );
    await close();
  });

  it("run_stream_case judges the clients with the same engine as the CLI", async () => {
    const { client, close } = await connect();
    const res = await client.callTool({ name: "run_stream_case", arguments: { scenario: "action-replay", minimize: true } });
    const data = res.structuredContent as { verdict: string; results: Row[]; minimized: { client: string }[] };
    expect(data.verdict).toBe("fail");
    expect(data.results.map((r) => [r.client, r.verdict, r.serverCounter])).toEqual([
      ["buggy", "fail", 2],
      ["fixed", "pass", 1],
    ]);
    expect(data.results[0]!.timeline).toBeUndefined();
    expect(data.minimized.map((m) => m.client)).toEqual(["buggy"]);
    await close();
  });

  it("accepts an inline scenario and reports bad input as a tool error", async () => {
    const { client, close } = await connect();
    const ok = await client.callTool({
      name: "run_stream_case",
      arguments: {
        clients: ["fixed"],
        includeTimeline: true,
        config: {
          schemaVersion: 1,
          name: "inline",
          events: [
            { type: "message-start", id: "a", messageId: "m" },
            { type: "delta", id: "b", messageId: "m", text: "Hi" },
            { type: "done", id: "c" },
          ],
          fault: { mode: "terminal", cutAfter: 2 },
        },
      },
    });
    const rows = (ok.structuredContent as { results: Row[] }).results;
    expect(rows[0]!.verdict).toBe("pass");
    expect(rows[0]!.timeline!.length).toBeGreaterThan(0);
    const bad = await client.callTool({ name: "run_stream_case", arguments: { scenario: "nope" } });
    expect(bad.isError).toBe(true);
    await close();
  });
});
