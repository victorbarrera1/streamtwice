import { describe, expect, it } from "vitest";
import { computeExpected, evaluate } from "../src/core/expect.js";
import type { Scenario } from "../src/core/types.js";

const base: Scenario = {
  schemaVersion: 1,
  name: "t",
  events: [
    { type: "message-start", id: "e1", messageId: "m1" },
    { type: "delta", id: "e2", messageId: "m1", text: "Hola" },
    { type: "delta", id: "e3", messageId: "m1", text: " mundo" },
    { type: "action", id: "e4", actionId: "a1", kind: "increment" },
    { type: "action", id: "e5", actionId: "a1", kind: "increment" },
    { type: "done", id: "e6" },
  ],
  fault: { mode: "replay", cutAfter: 2, replay: "all" },
};

describe("expectations", () => {
  it("derives the ideal final state from the script", () => {
    expect(computeExpected(base)).toEqual({
      messages: [{ messageId: "m1", text: "Hola mundo" }],
      counter: 1,
      status: "done",
      expectRecoverableError: false,
    });
  });

  it("a terminal cut expects the partial text and a recoverable error", () => {
    const e = computeExpected({ ...base, fault: { mode: "terminal", cutAfter: 2 } });
    expect(e.messages[0]!.text).toBe("Hola");
    expect(e.status).toBe("error");
    expect(e.expectRecoverableError).toBe(true);
  });

  it("flags every mismatching check", () => {
    const checks = evaluate(
      { messages: [{ messageId: "m1", text: "HolaHola mundo" }], counter: 2, loading: true, status: "streaming" },
      2,
      computeExpected(base),
    );
    expect(checks.filter((c) => !c.pass).map((c) => c.id)).toEqual([
      "visible-text",
      "action-counter",
      "side-effects",
      "loading-cleared",
      "final-status",
    ]);
  });
});
