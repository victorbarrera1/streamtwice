#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { BUILTIN_CLIENT_NAMES } from "../core/clients.js";
import type { Scenario } from "../core/types.js";
import { appRoute } from "./assets.js";
import { runCase, type CaseResult, type ObserverName } from "./engine.js";
import { minimizeFailure, type Minimized } from "./minimize.js";
import { describeFault, formatHuman, formatMarkdown } from "./report.js";
import { BUILTIN_SCENARIOS, ScenarioError, builtinScenario, parseScenario, scenarioSchema } from "./scenarios.js";
import { startStreamServer } from "./server.js";
import { VERSION } from "./version.js";

export const EXIT = { pass: 0, fail: 1, usage: 2, inconclusive: 3, internal: 4 } as const;

class UsageError extends Error {}

const HELP = `streamtwice ${VERSION}
Catch duplicated text and repeated side effects when a streaming (SSE) chat reconnects.

Usage:
  streamtwice run [options]       Run a scenario against chat clients and judge each one
  streamtwice list [--format json] List built-in scenarios and clients
  streamtwice serve [options]     Open the side-by-side demo page in your browser
  streamtwice schema              Print the JSON Schema for scenario files
  streamtwice --help | --version

Options for run:
  --scenario <name>     Built-in scenario (default: reconnect). See "streamtwice list".
  --config <file.json>  Scenario file instead of a built-in one (schemaVersion 1).
  --cut-after <n>       Cut the first connection after event n.
  --client <list>       Comma-separated clients or "all" (default: buggy,fixed).
  --observer <name>     node (default, no browser) or browser (Playwright + Chromium).
  --format <fmt>        human (default), json or markdown.
  --timeline <file>     Write the JSON timeline of every client to a file.
  --report <file>       Write a Markdown report to a file.
  --minimize            For each failing client, find the shortest case that still fails.
  --timeout <ms>        Deadline per client run (default 5000).

Options for serve:
  --scenario, --config, --cut-after, --client as above
  --delay <ms>          Pause between streamed events (default 400)
  --port <n>            Port on 127.0.0.1 (default: a free port)

Exit codes:
  0 every client passed   1 a client failed a check   2 usage or scenario error
  3 inconclusive (e.g. Chromium missing)   4 internal error

Example:
  streamtwice run --scenario reconnect --cut-after 2
`;

const intOption = (name: string, value: string | undefined, min: number): number | undefined => {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < min) throw new UsageError(`--${name} must be an integer >= ${min}, got "${value}"`);
  return Number(value);
};

async function loadScenario(values: { scenario?: string; config?: string; "cut-after"?: string; timeout?: string }): Promise<Scenario> {
  const cutAfter = intOption("cut-after", values["cut-after"], 1);
  const timeoutMs = intOption("timeout", values.timeout, 100);
  let scenario: Scenario;
  if (values.config) {
    if (values.scenario) throw new UsageError("Use either --scenario or --config, not both");
    let raw: string;
    try {
      raw = await readFile(values.config, "utf8");
    } catch (error) {
      throw new UsageError(`Cannot read ${values.config}: ${(error as Error).message}`);
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      throw new UsageError(`${values.config} is not valid JSON: ${(error as Error).message}`);
    }
    scenario = parseScenario(data);
    if (cutAfter !== undefined) scenario = parseScenario({ ...scenario, fault: { ...scenario.fault, cutAfter } });
  } else {
    scenario = builtinScenario(values.scenario ?? "reconnect", cutAfter);
  }
  return timeoutMs === undefined ? scenario : parseScenario({ ...scenario, timeoutMs });
}

function parseClients(value: string | undefined): string[] {
  if (!value) return ["buggy", "fixed"];
  if (value === "all") return [...BUILTIN_CLIENT_NAMES];
  const clients = value.split(",").map((c) => c.trim()).filter(Boolean);
  for (const c of clients) {
    if (!(BUILTIN_CLIENT_NAMES as string[]).includes(c)) {
      throw new UsageError(`Unknown client "${c}". Available: ${BUILTIN_CLIENT_NAMES.join(", ")}, all`);
    }
  }
  return clients;
}

export interface RunOutput {
  result: CaseResult;
  minimized: Minimized[];
}

async function commandRun(args: string[], out: (s: string) => void): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      scenario: { type: "string" },
      config: { type: "string" },
      "cut-after": { type: "string" },
      client: { type: "string" },
      observer: { type: "string" },
      format: { type: "string" },
      timeline: { type: "string" },
      report: { type: "string" },
      minimize: { type: "boolean" },
      timeout: { type: "string" },
    },
  });
  const format = values.format ?? "human";
  if (!["human", "json", "markdown"].includes(format)) throw new UsageError(`--format must be human, json or markdown`);
  const observer = (values.observer ?? "node") as ObserverName;
  if (!["node", "browser"].includes(observer)) throw new UsageError(`--observer must be node or browser`);
  const scenario = await loadScenario(values);
  const clients = parseClients(values.client);
  const result = await runCase({ scenario, clients, observer, log: (l) => process.stderr.write(`${l}\n`) });
  const minimized: Minimized[] = [];
  if (values.minimize) {
    for (const r of result.results.filter((x) => x.verdict === "fail")) {
      const m = await minimizeFailure({ scenario, client: r.client });
      if (m) minimized.push(m);
    }
  }
  if (values.timeline) {
    const timeline = Object.fromEntries(result.results.map((r) => [r.client, r.timeline]));
    await writeFile(values.timeline, `${JSON.stringify({ schemaVersion: result.schemaVersion, scenario: scenario.name, timeline }, null, 2)}\n`);
  }
  if (values.report) await writeFile(values.report, formatMarkdown(result, minimized));
  if (format === "json") out(JSON.stringify({ ...result, minimized }, null, 2));
  else if (format === "markdown") out(formatMarkdown(result, minimized));
  else out(formatHuman(result, minimized, process.stdout.isTTY === true));
  return EXIT[result.verdict];
}

async function commandList(args: string[], out: (s: string) => void): Promise<number> {
  const { values } = parseArgs({ args, strict: true, options: { format: { type: "string" } } });
  const scenarios = Object.values(BUILTIN_SCENARIOS).map((s) => ({
    name: s.name,
    events: s.events.length,
    fault: describeFault(s),
    description: s.description ?? "",
  }));
  if (values.format === "json") {
    out(JSON.stringify({ schemaVersion: 1, scenarios, clients: BUILTIN_CLIENT_NAMES }, null, 2));
    return EXIT.pass;
  }
  out("Scenarios:");
  for (const s of scenarios) out(`  ${s.name.padEnd(20)} ${s.description}`);
  out("");
  out(`Clients: ${BUILTIN_CLIENT_NAMES.join(", ")}`);
  return EXIT.pass;
}

async function commandServe(args: string[], out: (s: string) => void): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      scenario: { type: "string" },
      config: { type: "string" },
      "cut-after": { type: "string" },
      client: { type: "string" },
      delay: { type: "string" },
      port: { type: "string" },
    },
  });
  const scenario = await loadScenario(values);
  const clients = parseClients(values.client);
  const delay = intOption("delay", values.delay, 0) ?? 400;
  const port = intOption("port", values.port, 0);
  let server: Awaited<ReturnType<typeof startStreamServer>>;
  server = await startStreamServer({
    eventDelayMs: delay,
    ...(port !== undefined ? { port } : {}),
    staticRoutes: [
      appRoute(),
      {
        prefix: "/api/pair",
        async handle(_path, res) {
          const runs = clients.map((client) => ({ client, run: server.createRun(scenario).id }));
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ scenario, runs }));
          return true;
        },
      },
    ],
    log: (l) => process.stderr.write(`${l}\n`),
  });
  out(`Open ${server.url}/app/index.html to watch ${clients.join(" vs ")} on "${scenario.name}". Press Ctrl+C to stop.`);
  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await server.close();
  return EXIT.pass;
}

export async function main(argv: string[], out: (s: string) => void = (s) => process.stdout.write(`${s}\n`)): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (!command || command === "--help" || command === "-h" || command === "help") {
      out(HELP);
      return command ? EXIT.pass : EXIT.usage;
    }
    if (command === "--version" || command === "-v") {
      out(VERSION);
      return EXIT.pass;
    }
    if (rest.includes("--help") || rest.includes("-h")) {
      out(HELP);
      return EXIT.pass;
    }
    switch (command) {
      case "run":
        return await commandRun(rest, out);
      case "list":
        return await commandList(rest, out);
      case "serve":
        return await commandServe(rest, out);
      case "schema":
        out(JSON.stringify(z.toJSONSchema(scenarioSchema), null, 2));
        return EXIT.pass;
      default:
        throw new UsageError(`Unknown command "${command}". Run "streamtwice --help".`);
    }
  } catch (error) {
    if (error instanceof UsageError || error instanceof ScenarioError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      process.stderr.write(`streamtwice: ${(error as Error).message}\n`);
      return EXIT.usage;
    }
    process.stderr.write(`streamtwice: internal error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    return EXIT.internal;
  }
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
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
