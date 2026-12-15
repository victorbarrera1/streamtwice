import { z } from "zod";
import type { Scenario, ScriptEvent } from "../core/types.js";

const id = z.string().min(1).max(200);
const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message-start"), id, messageId: id, role: z.literal("assistant").optional() }).strict(),
  z.object({ type: z.literal("delta"), id, messageId: id, text: z.string().max(10_000) }).strict(),
  z.object({ type: z.literal("action"), id, actionId: id, kind: z.literal("increment") }).strict(),
  z.object({ type: z.literal("message-end"), id, messageId: id }).strict(),
  z.object({ type: z.literal("done"), id }).strict(),
]);

export const scenarioSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1).max(100),
    description: z.string().max(1000).optional(),
    events: z.array(eventSchema).min(1).max(1000),
    fault: z
      .object({
        mode: z.enum(["none", "replay", "terminal"]),
        cutAfter: z.number().int().min(1).optional(),
        replay: z.union([z.literal("all"), z.number().int().min(0)]).optional(),
      })
      .strict(),
    timeoutMs: z.number().int().min(100).max(120_000).optional(),
  })
  .strict();

export class ScenarioError extends Error {
  override readonly name = "ScenarioError";
}

/** Validate an untrusted scenario (from a file, the CLI or MCP) and check references between events. */
export function parseScenario(input: unknown): Scenario {
  const result = scenarioSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new ScenarioError(`Invalid scenario: ${issues}`);
  }
  const scenario = result.data as Scenario;
  const ids = new Set<string>();
  const started = new Set<string>();
  scenario.events.forEach((event, index) => {
    if (ids.has(event.id)) throw new ScenarioError(`Invalid scenario: events.${index}.id "${event.id}" is used twice; event ids must be unique`);
    ids.add(event.id);
    if (event.type === "message-start") started.add(event.messageId);
    if ((event.type === "delta" || event.type === "message-end") && !started.has(event.messageId)) {
      throw new ScenarioError(`Invalid scenario: events.${index} refers to message "${event.messageId}" before its message-start`);
    }
  });
  const { fault } = scenario;
  if (fault.mode !== "none") {
    if (fault.cutAfter === undefined) throw new ScenarioError(`Invalid scenario: fault.cutAfter is required for mode "${fault.mode}"`);
    if (fault.cutAfter >= scenario.events.length) {
      throw new ScenarioError(
        `Invalid scenario: fault.cutAfter (${fault.cutAfter}) must be smaller than the number of events (${scenario.events.length})`,
      );
    }
  }
  if (fault.mode !== "replay" && fault.replay !== undefined) {
    throw new ScenarioError('Invalid scenario: fault.replay only applies to mode "replay"');
  }
  return scenario;
}

const holaMundo: ScriptEvent[] = [
  { type: "message-start", id: "e1", messageId: "m1", role: "assistant" },
  { type: "delta", id: "e2", messageId: "m1", text: "Hola" },
  { type: "delta", id: "e3", messageId: "m1", text: " mundo" },
  { type: "action", id: "e4", actionId: "add-to-cart-1", kind: "increment" },
  { type: "message-end", id: "e5", messageId: "m1" },
  { type: "done", id: "e6" },
];

export const BUILTIN_SCENARIOS: Record<string, Scenario> = {
  healthy: {
    schemaVersion: 1,
    name: "healthy",
    description: "No fault. Every client must show one \"Hola mundo\" and run the action once.",
    events: holaMundo,
    fault: { mode: "none" },
  },
  reconnect: {
    schemaVersion: 1,
    name: "reconnect",
    description:
      "The connection drops after \"Hola\". On reconnect the server ignores Last-Event-ID and repeats what was already sent.",
    events: holaMundo,
    fault: { mode: "replay", cutAfter: 2, replay: "all" },
  },
  resume: {
    schemaVersion: 1,
    name: "resume",
    description: "Same cut, but the server honours Last-Event-ID. Shows that the duplication needs a replaying server.",
    events: holaMundo,
    fault: { mode: "replay", cutAfter: 2, replay: 0 },
  },
  "action-replay": {
    schemaVersion: 1,
    name: "action-replay",
    description: "The cut happens right after the action event, so the replay repeats a side effect.",
    events: holaMundo,
    fault: { mode: "replay", cutAfter: 4, replay: "all" },
  },
  "identical-chunks": {
    schemaVersion: 1,
    name: "identical-chunks",
    description: "Two legitimate chunks with identical text and different ids (\"ja\" + \"ja\"), then a replaying reconnect.",
    events: [
      { type: "message-start", id: "e1", messageId: "m1", role: "assistant" },
      { type: "delta", id: "e2", messageId: "m1", text: "ja" },
      { type: "delta", id: "e3", messageId: "m1", text: "ja" },
      { type: "delta", id: "e4", messageId: "m1", text: "!" },
      { type: "message-end", id: "e5", messageId: "m1" },
      { type: "done", id: "e6" },
    ],
    fault: { mode: "replay", cutAfter: 3, replay: 1 },
  },
  "duplicate-action-id": {
    schemaVersion: 1,
    name: "duplicate-action-id",
    description: "No network fault: the server emits the same actionId twice under different event ids.",
    events: [
      { type: "message-start", id: "e1", messageId: "m1", role: "assistant" },
      { type: "delta", id: "e2", messageId: "m1", text: "Added to cart" },
      { type: "action", id: "e3", actionId: "add-to-cart-1", kind: "increment" },
      { type: "action", id: "e4", actionId: "add-to-cart-1", kind: "increment" },
      { type: "message-end", id: "e5", messageId: "m1" },
      { type: "done", id: "e6" },
    ],
    fault: { mode: "none" },
  },
  terminal: {
    schemaVersion: 1,
    name: "terminal",
    description: "The connection drops after \"Hola\" and every reconnect is refused (HTTP 503).",
    events: holaMundo,
    fault: { mode: "terminal", cutAfter: 2 },
  },
};

/** Resolve a built-in scenario by name and apply an optional cut override. */
export function builtinScenario(name: string, cutAfter?: number): Scenario {
  const found = BUILTIN_SCENARIOS[name];
  if (!found) {
    throw new ScenarioError(`Unknown scenario "${name}". Available: ${Object.keys(BUILTIN_SCENARIOS).join(", ")}`);
  }
  const scenario: Scenario = structuredClone(found);
  if (cutAfter !== undefined) {
    if (scenario.fault.mode === "none") throw new ScenarioError(`Scenario "${name}" has no network fault; --cut-after does not apply`);
    scenario.fault.cutAfter = cutAfter;
  }
  return parseScenario(scenario);
}
