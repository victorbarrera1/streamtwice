import type { ChatStatus, ChatView, Scenario, ScriptEvent } from "./types.js";

/** What a correct client must end with, derived only from the scenario script. */
export interface Expected {
  messages: { messageId: string; text: string }[];
  counter: number;
  status: Exclude<ChatStatus, "streaming">;
  /** True when the stream is cut for good: the UI must stop loading and offer a recoverable error. */
  expectRecoverableError: boolean;
}

/** Events the client can ever receive under the scenario's fault (every event, or only those before a terminal cut). */
export function deliverableEvents(scenario: Scenario): ScriptEvent[] {
  const { fault, events } = scenario;
  if (fault.mode === "terminal") return events.slice(0, fault.cutAfter ?? 0);
  return events;
}

export function computeExpected(scenario: Scenario): Expected {
  const seen = new Set<string>();
  const messages: { messageId: string; text: string }[] = [];
  const actions = new Set<string>();
  let done = false;
  for (const event of deliverableEvents(scenario)) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    switch (event.type) {
      case "message-start":
        if (!messages.some((m) => m.messageId === event.messageId)) messages.push({ messageId: event.messageId, text: "" });
        break;
      case "delta": {
        const target = messages.find((m) => m.messageId === event.messageId);
        if (target) target.text += event.text;
        break;
      }
      case "action":
        actions.add(event.actionId);
        break;
      case "done":
        done = true;
        break;
      case "message-end":
        break;
    }
  }
  return {
    messages,
    counter: actions.size,
    status: done ? "done" : "error",
    expectRecoverableError: !done,
  };
}

export type CheckId =
  | "visible-text"
  | "message-count"
  | "action-counter"
  | "side-effects"
  | "loading-cleared"
  | "final-status"
  | "recoverable-error";

export interface Check {
  id: CheckId;
  pass: boolean;
  expected: string | number | boolean;
  actual: string | number | boolean;
}

export const CHECK_LABELS: Record<CheckId, string> = {
  "visible-text": "Visible text",
  "message-count": "Number of messages",
  "action-counter": "Action counter shown in the UI",
  "side-effects": "Side effects executed on the server",
  "loading-cleared": "Loading indicator cleared",
  "final-status": "Final status",
  "recoverable-error": "Recoverable error offered",
};

export function visibleText(messages: { text: string }[]): string {
  return messages.map((m) => m.text).join("\n");
}

/** Compare what the user sees (and what really ran on the server) against the expectation. */
export function evaluate(view: ChatView, serverCounter: number, expected: Expected): Check[] {
  const checks: Check[] = [
    {
      id: "visible-text",
      expected: visibleText(expected.messages),
      actual: visibleText(view.messages),
      pass: visibleText(view.messages) === visibleText(expected.messages),
    },
    {
      id: "message-count",
      expected: expected.messages.length,
      actual: view.messages.length,
      pass: view.messages.length === expected.messages.length,
    },
    { id: "action-counter", expected: expected.counter, actual: view.counter, pass: view.counter === expected.counter },
    { id: "side-effects", expected: expected.counter, actual: serverCounter, pass: serverCounter === expected.counter },
    { id: "loading-cleared", expected: false, actual: view.loading, pass: view.loading === false },
    { id: "final-status", expected: expected.status, actual: view.status, pass: view.status === expected.status },
  ];
  if (expected.expectRecoverableError) {
    const recoverable = view.error?.recoverable === true;
    checks.push({ id: "recoverable-error", expected: true, actual: recoverable, pass: recoverable });
  }
  return checks;
}
