import { describe, expect, it } from "vitest";
import { runCase, type CaseResult } from "../src/node/engine.js";
import { builtinScenario } from "../src/node/scenarios.js";

const verdicts = (r: CaseResult) => Object.fromEntries(r.results.map((x) => [x.client, x.verdict]));
const failed = (r: CaseResult, client: string) =>
  r.results.find((x) => x.client === client)!.checks.filter((c) => !c.pass).map((c) => c.id);

describe("engine with the Node observer (integration, real local HTTP)", () => {
  it("reconnect after 'Hola': buggy duplicates, fixed ends with one 'Hola mundo'", async () => {
    const r = await runCase({ scenario: builtinScenario("reconnect", 2), clients: ["buggy", "fixed"] });
    expect(verdicts(r)).toEqual({ buggy: "fail", fixed: "pass" });
    const fixed = r.results.find((x) => x.client === "fixed")!;
    expect(fixed.view!.messages).toEqual([{ messageId: "m1", text: "Hola mundo" }]);
    expect(fixed.connections).toBe(2);
    const buggy = r.results.find((x) => x.client === "buggy")!;
    expect(buggy.view!.messages.map((m) => m.text)).toEqual(["HolaHola mundo", ""]);
    expect(failed(r, "buggy")).toEqual(["visible-text", "message-count"]);
    expect(r.verdict).toBe("fail");
  });

  it("healthy stream: every variant passes", async () => {
    const r = await runCase({ scenario: builtinScenario("healthy") });
    expect(verdicts(r)).toEqual({ buggy: "pass", fixed: "pass", "text-dedupe": "pass" });
    expect(r.verdict).toBe("pass");
  });

  it("a server that honours Last-Event-ID hides the bug", async () => {
    const r = await runCase({ scenario: builtinScenario("resume"), clients: ["buggy", "fixed"] });
    expect(verdicts(r)).toEqual({ buggy: "pass", fixed: "pass" });
  });

  it("replayed action: buggy runs the side effect twice, fixed once", async () => {
    const r = await runCase({ scenario: builtinScenario("action-replay"), clients: ["buggy", "fixed"] });
    expect(verdicts(r)).toEqual({ buggy: "fail", fixed: "pass" });
    expect(r.results.find((x) => x.client === "buggy")!.serverCounter).toBe(2);
    expect(r.results.find((x) => x.client === "fixed")!.serverCounter).toBe(1);
  });

  it("same actionId under two event ids: only the fixed client counts it once", async () => {
    const r = await runCase({ scenario: builtinScenario("duplicate-action-id"), clients: ["buggy", "fixed"] });
    expect(verdicts(r)).toEqual({ buggy: "fail", fixed: "pass" });
    expect(failed(r, "buggy")).toEqual(["action-counter", "side-effects"]);
  });

  it("identical legitimate chunks are kept by fixed and lost by the text-dedupe fix", async () => {
    const r = await runCase({ scenario: builtinScenario("identical-chunks") });
    expect(verdicts(r)).toEqual({ buggy: "fail", fixed: "pass", "text-dedupe": "fail" });
    const td = r.results.find((x) => x.client === "text-dedupe")!;
    expect(td.view!.messages[0]!.text).toBe("ja!");
  });

  it("terminal cut: fixed stops loading with a recoverable error, buggy keeps spinning", async () => {
    const r = await runCase({ scenario: builtinScenario("terminal"), clients: ["buggy", "fixed"] });
    expect(verdicts(r)).toEqual({ buggy: "fail", fixed: "pass" });
    const fixed = r.results.find((x) => x.client === "fixed")!;
    expect(fixed.view).toMatchObject({ loading: false, status: "error", error: { recoverable: true } });
    expect(failed(r, "buggy")).toEqual(["loading-cleared", "final-status", "recoverable-error"]);
    expect(fixed.connections).toBe(4);
  });

  it("records a timeline with server and client entries in time order", async () => {
    const r = await runCase({ scenario: builtinScenario("reconnect"), clients: ["fixed"] });
    const tl = r.results[0]!.timeline;
    expect(tl.some((e) => e.source === "server" && e.kind === "cut")).toBe(true);
    expect(tl.filter((e) => e.kind === "event-received" && e.outcome === "dropped")).toHaveLength(2);
    for (let i = 1; i < tl.length; i += 1) expect(tl[i]!.t).toBeGreaterThanOrEqual(tl[i - 1]!.t);
  });

  it("rejects unknown clients", async () => {
    await expect(runCase({ scenario: builtinScenario("healthy"), clients: ["nope"] })).rejects.toThrow(/Unknown client/);
  });
});
