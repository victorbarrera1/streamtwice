import { describe, expect, it } from "vitest";
import { minimizeFailure } from "../src/node/minimize.js";
import { builtinScenario } from "../src/node/scenarios.js";
import { runCase } from "../src/node/engine.js";

describe("minimizer", () => {
  it("shrinks the reconnect failure of the buggy client and the result still fails", async () => {
    const original = builtinScenario("reconnect", 2);
    const m = await minimizeFailure({ scenario: original, client: "buggy" });
    expect(m).not.toBeNull();
    expect(m!.minimalEvents).toBeLessThan(original.events.length);
    expect(m!.scenario.fault.cutAfter).toBe(1);
    expect(m!.result.verdict).toBe("fail");
    // Re-run independently: the minimal case must still reproduce.
    const again = await runCase({ scenario: m!.scenario, clients: ["buggy"] });
    expect(again.results[0]!.checks.find((c) => c.id === m!.check)!.pass).toBe(false);
    // And the fixed client passes the minimal case.
    const fixed = await runCase({ scenario: m!.scenario, clients: ["fixed"] });
    expect(fixed.verdict).toBe("pass");
  });

  it("returns null when the client already passes", async () => {
    expect(await minimizeFailure({ scenario: builtinScenario("reconnect"), client: "fixed" })).toBeNull();
  });

  it("respects the run budget", async () => {
    const m = await minimizeFailure({ scenario: builtinScenario("action-replay"), client: "buggy", maxRuns: 3 });
    expect(m!.runs).toBeLessThanOrEqual(3);
  });
});
