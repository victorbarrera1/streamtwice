/**
 * Protocol check for the local MCP server: start it over stdio as a client would,
 * initialize, list tools and call run_stream_case on the demo scenario.
 * This proves the MCP protocol works; it does not prove any specific AI client works.
 */
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

interface ClientRow {
  client: string;
  verdict: string;
  view?: { messages: { text: string }[] };
}

const serverPath = fileURLToPath(new URL("../node/mcp.js", import.meta.url));
const failures: string[] = [];
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failures.push(label);
};

const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], stderr: "pipe" });
const client = new Client({ name: "streamtwice-test-mcp", version: "0.1.0" });
const started = Date.now();
try {
  await client.connect(transport);
  const info = client.getServerVersion();
  check(info?.name === "streamtwice", `initialize: server ${info?.name} ${info?.version}`);

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  check(names.includes("run_stream_case"), `tools/list: ${names.join(", ")}`);

  const result = await client.callTool({ name: "run_stream_case", arguments: { scenario: "reconnect", cutAfter: 2 } });
  const structured = result.structuredContent as { verdict?: string; results?: ClientRow[] } | undefined;
  const rows = structured?.results ?? [];
  const buggy = rows.find((r) => r.client === "buggy");
  const fixed = rows.find((r) => r.client === "fixed");
  check(result.isError !== true, "tools/call run_stream_case returned without error");
  check(buggy?.verdict === "fail", `buggy client flagged: ${JSON.stringify(buggy?.view?.messages.map((m) => m.text))}`);
  check(fixed?.verdict === "pass", `fixed client passes: ${JSON.stringify(fixed?.view?.messages.map((m) => m.text))}`);

  const bad = await client.callTool({ name: "run_stream_case", arguments: { scenario: "does-not-exist" } });
  check(bad.isError === true, "unknown scenario is reported as a tool error");
} catch (error) {
  failures.push(String(error));
  console.error(error);
} finally {
  await client.close();
}

console.log(`\n${failures.length === 0 ? "MCP protocol check passed" : `MCP protocol check failed (${failures.length})`} in ${Date.now() - started} ms`);
process.exitCode = failures.length === 0 ? 0 : 1;
