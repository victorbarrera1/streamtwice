import { BUILTIN_CLIENT_NAMES } from "../core/clients.js";
import { computeExpected, evaluate, type Check, type Expected } from "../core/expect.js";
import type { ChatView, ClientTimelineRecord, Scenario, TimelineEntry } from "../core/types.js";
import { createNodeObserver, type Observer } from "./observers.js";
import { appRoute } from "./assets.js";
import { startStreamServer, type StreamServer } from "./server.js";
import { RESULT_SCHEMA_VERSION, VERSION } from "./version.js";

export type Verdict = "pass" | "fail" | "inconclusive";
export type ObserverName = "node" | "browser";

export interface ClientResult {
  client: string;
  verdict: Verdict;
  checks: Check[];
  view: ChatView | null;
  serverCounter: number;
  settled: boolean;
  connections: number;
  durationMs: number;
  timeline: TimelineEntry[];
  error?: string;
}

export interface CaseResult {
  schemaVersion: typeof RESULT_SCHEMA_VERSION;
  tool: "streamtwice";
  version: string;
  observer: ObserverName;
  scenario: Scenario;
  expected: Expected;
  verdict: Verdict;
  results: ClientResult[];
}

export interface RunCaseOptions {
  scenario: Scenario;
  clients?: string[];
  observer?: ObserverName | Observer;
  /** Reuse a running server (the minimizer does this); otherwise one is started and closed. */
  server?: StreamServer;
  log?: (line: string) => void;
}

export const DEFAULT_TIMEOUT_MS = 5_000;
/** Pause before a cut when a real browser reads the stream (see StreamServerOptions.cutGraceMs). */
export const BROWSER_CUT_GRACE_MS = 300;

export function overallVerdict(verdicts: Verdict[]): Verdict {
  if (verdicts.includes("fail")) return "fail";
  if (verdicts.includes("inconclusive")) return "inconclusive";
  return "pass";
}

async function makeObserver(name: ObserverName): Promise<Observer> {
  if (name === "node") return createNodeObserver();
  // Loaded lazily so that the Node observer never needs Playwright or a browser.
  const { createBrowserObserver } = await import("./browser-observer.js");
  return createBrowserObserver();
}

/** Run one scenario against one or more client variants and judge each against the scenario's expectation. */
export async function runCase(options: RunCaseOptions): Promise<CaseResult> {
  const { scenario } = options;
  const clients = options.clients ?? [...BUILTIN_CLIENT_NAMES];
  for (const client of clients) {
    if (!(BUILTIN_CLIENT_NAMES as string[]).includes(client)) {
      throw new Error(`Unknown client "${client}". Available: ${BUILTIN_CLIENT_NAMES.join(", ")}`);
    }
  }
  const expected = computeExpected(scenario);
  const timeoutMs = scenario.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ownServer = !options.server;
  const observerName: ObserverName =
    typeof options.observer === "object" ? options.observer.name : (options.observer ?? "node");
  const server =
    options.server ??
    (await startStreamServer({
      staticRoutes: [appRoute()],
      ...(observerName === "browser" ? { cutGraceMs: BROWSER_CUT_GRACE_MS } : {}),
      ...(options.log ? { log: options.log } : {}),
    }));
  let observer: Observer | undefined;
  try {
    let setupError: string | undefined;
    try {
      observer = typeof options.observer === "object" ? options.observer : await makeObserver(observerName);
    } catch (error) {
      setupError = error instanceof Error ? error.message : String(error);
    }
    const results = await Promise.all(
      clients.map(async (client): Promise<ClientResult> => {
        const run = server.createRun(scenario);
        const started = performance.now();
        const base = { client, serverCounter: 0, settled: false, connections: 0, timeline: run.timeline };
        if (!observer) {
          return { ...base, verdict: "inconclusive", checks: [], view: null, durationMs: 0, error: setupError ?? "observer unavailable" };
        }
        try {
          const record = (entry: ClientTimelineRecord, t?: number) =>
            run.timeline.push({ t: t ?? Math.round(performance.now() - run.startedAt), ...entry } as TimelineEntry);
          const { view, settled } = await observer.observe({ server, run, client, timeoutMs, record });
          const checks = evaluate(view, run.counter, expected);
          return {
            ...base,
            verdict: checks.every((c) => c.pass) ? "pass" : "fail",
            checks,
            view,
            serverCounter: run.counter,
            settled,
            connections: run.connections,
            durationMs: Math.round(performance.now() - started),
            timeline: [...run.timeline].sort((a, b) => a.t - b.t),
          };
        } catch (error) {
          return {
            ...base,
            verdict: "inconclusive",
            checks: [],
            view: null,
            durationMs: Math.round(performance.now() - started),
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    return {
      schemaVersion: RESULT_SCHEMA_VERSION,
      tool: "streamtwice",
      version: VERSION,
      observer: observerName,
      scenario,
      expected,
      verdict: overallVerdict(results.map((r) => r.verdict)),
      results,
    };
  } finally {
    if (observer && typeof options.observer !== "object") await observer.close();
    if (ownServer) await server.close();
  }
}
