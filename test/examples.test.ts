import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { runCase } from "../src/node/engine.js";
import { parseScenario } from "../src/node/scenarios.js";

const read = (path: string) => readFile(new URL(`../examples/${path}`, import.meta.url), "utf8");
const ENTRY = /\/dist\/node\/mcp\.js$/;

describe("example MCP client configs", () => {
  it.each([
    ["Claude Code", "clients/claude-code/.mcp.json"],
    ["Cursor", "clients/cursor/.cursor/mcp.json"],
    ["Antigravity", "clients/antigravity/.agents/mcp_config.json"],
  ])("%s config is valid JSON with a stdio entry for the MCP server", async (_name, path) => {
    const config = JSON.parse(await read(path));
    const entry = config.mcpServers.streamtwice;
    expect(entry.command).toBe("node");
    expect(entry.args[0]).toMatch(ENTRY);
  });

  it("Codex config declares mcp_servers.streamtwice with command and args", async () => {
    const toml = await read("clients/codex/.codex/config.toml");
    expect(toml).toMatch(/^\[mcp_servers\.streamtwice\]$/m);
    expect(toml).toMatch(/^command = "node"$/m);
    expect(toml).toMatch(/^args = \["[^"]+\/dist\/node\/mcp\.js"\]$/m);
  });
});

describe("example scenarios", () => {
  it("reconnect.json reproduces the spec case", async () => {
    const result = await runCase({ scenario: parseScenario(JSON.parse(await read("scenarios/reconnect.json"))), clients: ["buggy", "fixed"] });
    expect(result.results.map((r) => r.verdict)).toEqual(["fail", "pass"]);
  });

  it("two-replies-tool-call.json: text looks right but the buggy client books twice", async () => {
    const scenario = parseScenario(JSON.parse(await read("scenarios/two-replies-tool-call.json")));
    const result = await runCase({ scenario, clients: ["buggy", "fixed"] });
    const buggy = result.results[0]!;
    expect(buggy.checks.filter((c) => !c.pass).map((c) => c.id)).toEqual(["action-counter", "side-effects"]);
    expect(buggy.serverCounter).toBe(2);
    expect(result.results[1]!.verdict).toBe("pass");
  });
});
