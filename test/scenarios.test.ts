import { describe, expect, it } from "vitest";
import { BUILTIN_SCENARIOS, builtinScenario, parseScenario } from "../src/node/scenarios.js";

describe("scenario validation", () => {
  it("accepts every built-in scenario", () => {
    for (const scenario of Object.values(BUILTIN_SCENARIOS)) expect(() => parseScenario(scenario)).not.toThrow();
  });

  it("rejects duplicated event ids", () => {
    const s = structuredClone(BUILTIN_SCENARIOS.healthy!);
    s.events[2] = { ...s.events[2]!, id: "e1" };
    expect(() => parseScenario(s)).toThrow(/used twice/);
  });

  it("rejects a delta that refers to an unknown message", () => {
    const s = structuredClone(BUILTIN_SCENARIOS.healthy!);
    s.events.shift();
    expect(() => parseScenario(s)).toThrow(/before its message-start/);
  });

  it("rejects a cut beyond the script and unknown fields", () => {
    expect(() => builtinScenario("reconnect", 99)).toThrow(/smaller than the number of events/);
    expect(() => parseScenario({ ...BUILTIN_SCENARIOS.healthy, extra: true })).toThrow(/Unrecognized key/);
  });

  it("applies a cut override and reports unknown names", () => {
    expect(builtinScenario("reconnect", 3).fault.cutAfter).toBe(3);
    expect(() => builtinScenario("nope")).toThrow(/Available: healthy/);
    expect(() => builtinScenario("healthy", 2)).toThrow(/no network fault/);
  });
});
