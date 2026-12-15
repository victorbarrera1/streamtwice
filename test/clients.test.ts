import { describe, expect, it } from "vitest";
import { createBuggyClient, createFixedClient, createTextDedupeClient } from "../src/core/clients.js";
import type { ClientLogic, ScriptEvent, WireEvent } from "../src/core/types.js";

const script: ScriptEvent[] = [
  { type: "message-start", id: "e1", messageId: "m1" },
  { type: "delta", id: "e2", messageId: "m1", text: "Hola" },
  { type: "delta", id: "e3", messageId: "m1", text: " mundo" },
  { type: "action", id: "e4", actionId: "a1", kind: "increment" },
  { type: "done", id: "e5" },
];
const wire = (i: number): WireEvent => ({ ...script[i]!, seq: i + 1 });

async function feed(logic: ClientLogic, order: number[]) {
  let counter = 0;
  const performAction = async () => ++counter;
  for (const i of order) await logic.apply(wire(i), performAction);
  return { view: logic.view(), counter };
}

// Delivered: 1, 2, then a reconnect replays 1, 2 and continues.
const replayOrder = [0, 1, 0, 1, 2, 3, 4];

describe("client variants", () => {
  it("buggy client duplicates text and messages on replay", async () => {
    const { view } = await feed(createBuggyClient(), replayOrder);
    expect(view.messages.map((m) => m.text)).toEqual(["HolaHola mundo", ""]);
  });

  it("fixed client keeps one coherent answer on replay", async () => {
    const { view, counter } = await feed(createFixedClient(), replayOrder);
    expect(view.messages).toEqual([{ messageId: "m1", text: "Hola mundo" }]);
    expect(view.status).toBe("done");
    expect(counter).toBe(1);
  });

  it("buggy client runs a replayed action twice, fixed runs it once", async () => {
    const order = [0, 1, 2, 3, 3, 4];
    expect((await feed(createBuggyClient(), order)).counter).toBe(2);
    expect((await feed(createFixedClient(), order)).counter).toBe(1);
  });

  it("fixed client keeps identical text that arrives with different ids", async () => {
    const logic = createFixedClient();
    let n = 0;
    const act = async () => ++n;
    await logic.apply({ type: "message-start", id: "s", messageId: "m", seq: 1 }, act);
    await logic.apply({ type: "delta", id: "a", messageId: "m", text: "ja", seq: 2 }, act);
    await logic.apply({ type: "delta", id: "b", messageId: "m", text: "ja", seq: 3 }, act);
    expect(logic.view().messages[0]!.text).toBe("jaja");
  });

  it("fixed client does not run the same actionId twice even with a new event id", async () => {
    const logic = createFixedClient();
    let n = 0;
    const act = async () => ++n;
    await logic.apply({ type: "action", id: "x1", actionId: "same", kind: "increment", seq: 1 }, act);
    await logic.apply({ type: "action", id: "x2", actionId: "same", kind: "increment", seq: 2 }, act);
    expect(n).toBe(1);
  });

  it("text-dedupe client wrongly merges legitimate identical chunks", async () => {
    const logic = createTextDedupeClient();
    const act = async () => 0;
    await logic.apply({ type: "message-start", id: "s", messageId: "m", seq: 1 }, act);
    await logic.apply({ type: "delta", id: "a", messageId: "m", text: "ja", seq: 2 }, act);
    await logic.apply({ type: "delta", id: "b", messageId: "m", text: "ja", seq: 3 }, act);
    expect(logic.view().messages[0]!.text).toBe("ja");
  });

  it("on give-up, fixed shows a recoverable error and buggy keeps loading", () => {
    const fixed = createFixedClient();
    fixed.onGiveUp("refused");
    expect(fixed.view()).toMatchObject({ loading: false, status: "error", error: { recoverable: true } });
    const buggy = createBuggyClient();
    buggy.onGiveUp("refused");
    expect(buggy.view()).toMatchObject({ loading: true, status: "streaming" });
  });

  it("fixed client returns to loading when the user retries", () => {
    const fixed = createFixedClient();
    fixed.onGiveUp("refused");
    fixed.onRetry?.();
    expect(fixed.view()).toMatchObject({ loading: true, status: "streaming" });
    expect(fixed.view().error).toBeUndefined();
  });

  it("all variants stop reconnecting after three attempts", () => {
    for (const make of [createBuggyClient, createFixedClient, createTextDedupeClient]) {
      const logic = make();
      expect(logic.onConnectionLost(3).retry).toBe(true);
      expect(logic.onConnectionLost(4).retry).toBe(false);
    }
  });
});
