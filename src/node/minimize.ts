import type { CheckId } from "../core/expect.js";
import type { Scenario } from "../core/types.js";
import { runCase, type ClientResult } from "./engine.js";
import { parseScenario } from "./scenarios.js";
import { appRoute } from "./assets.js";
import { startStreamServer } from "./server.js";

export interface Minimized {
  client: string;
  /** The check that had to keep failing for a candidate to count as a reproduction. */
  check: CheckId;
  originalEvents: number;
  minimalEvents: number;
  /** How many candidate scenarios were executed. */
  runs: number;
  /** The smallest scenario found. It was executed and reproduced the failure. */
  scenario: Scenario;
  /** The verified run of the minimal scenario. */
  result: ClientResult;
}

export interface MinimizeOptions {
  scenario: Scenario;
  client: string;
  maxRuns?: number;
}

/**
 * Shrink a failing scenario for one client: first the smallest cut that still fails, then
 * greedy removal of single events. Every candidate is really executed; nothing is inferred.
 * Returns null when the client does not fail the original scenario.
 */
export async function minimizeFailure(options: MinimizeOptions): Promise<Minimized | null> {
  const maxRuns = options.maxRuns ?? 80;
  const server = await startStreamServer({ staticRoutes: [appRoute()] });
  let runs = 0;
  const execute = async (scenario: Scenario): Promise<ClientResult> => {
    runs += 1;
    const result = await runCase({ scenario, clients: [options.client], server, observer: "node" });
    return result.results[0]!;
  };
  try {
    const original = await execute(options.scenario);
    const firstFailure = original.checks.find((c) => !c.pass);
    if (original.verdict !== "fail" || !firstFailure) return null;
    const check = firstFailure.id;
    const reproduces = (r: ClientResult) => r.verdict === "fail" && r.checks.some((c) => c.id === check && !c.pass);

    let best = options.scenario;
    let bestResult = original;
    const tryCandidate = async (candidate: unknown): Promise<boolean> => {
      if (runs >= maxRuns) return false;
      let parsed: Scenario;
      try {
        parsed = parseScenario(candidate);
      } catch {
        return false;
      }
      const r = await execute(parsed);
      if (!reproduces(r)) return false;
      best = parsed;
      bestResult = r;
      return true;
    };

    const cut = best.fault.cutAfter;
    if (cut !== undefined) {
      for (let c = 1; c < cut; c += 1) {
        if (await tryCandidate({ ...best, fault: { ...best.fault, cutAfter: c } })) break;
      }
    }

    let progress = true;
    while (progress && runs < maxRuns) {
      progress = false;
      for (let i = 0; i < best.events.length && runs < maxRuns; i += 1) {
        const events = best.events.filter((_, index) => index !== i);
        const fault = { ...best.fault };
        if (fault.cutAfter !== undefined && i < fault.cutAfter) fault.cutAfter -= 1;
        if (fault.cutAfter !== undefined && fault.cutAfter < 1) continue;
        if (await tryCandidate({ ...best, events, fault })) {
          progress = true;
          i -= 1;
        }
      }
    }

    return {
      client: options.client,
      check,
      originalEvents: options.scenario.events.length,
      minimalEvents: best.events.length,
      runs,
      scenario: { ...best, name: `${options.scenario.name}-minimal` },
      result: bestResult,
    };
  } finally {
    await server.close();
  }
}
